// tests/api/slots/bulk-dst.test.ts
//
// POST /api/slots/bulk (weekly template shape): Zurich wall-clock -> UTC instants across the two
// clock changes, the slot loop's "only if it fits" rule, and the duration <= 0 guard. Drives the
// REAL route and the REAL lib/time/zurich; only Supabase, the rate limiter and the clock are
// stubbed. No DB, no network.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

// The route builds calendar dates with local Date getters; production runs on the edge in UTC.
process.env.TZ = "UTC";

const SALON = "11111111-1111-4111-8111-111111111111";
const SERVICE = "22222222-2222-4222-8222-222222222222";
const USER = "33333333-3333-4333-8333-333333333333";

vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: vi.fn(() => Promise.resolve(null)), generalLimiter: {} }));

let duration: number | null;
let inserted: { starts_at: string; ends_at: string }[] | null;
let insertCalls: number;

vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: () =>
    Promise.resolve({
      auth: { getUser: () => Promise.resolve({ data: { user: { id: USER } } }) },
      from: (table: string) => {
        if (table === "salons") return makeQueryBuilder({ data: { owner_id: USER }, error: null });
        if (table === "services") return makeQueryBuilder({ data: { id: SERVICE, salon_id: SALON, duration_minutes: duration }, error: null });
        if (table === "availability_slots") {
          const b = makeQueryBuilder({ data: [], error: null }); // no existing slots to dedup against
          b.insert = vi.fn((rows: { starts_at: string; ends_at: string }[]) => {
            insertCalls++;
            inserted = rows;
            return makeQueryBuilder({ data: rows, error: null });
          });
          return b;
        }
        throw new Error(`unexpected table ${table}`);
      },
    }),
}));

async function post(template: Record<string, { start: string; end: string } | null>, weeks = 1) {
  const { POST } = await import("@/app/api/slots/bulk/route");
  const res = await POST(
    new NextRequest("http://localhost/api/slots/bulk", {
      method: "POST",
      // The schema's record over the weekday enum is exhaustive: closed days are explicit nulls.
      body: JSON.stringify({ salon_id: SALON, service_id: SERVICE, weeks, template: { mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null, ...template } }),
    }),
  );
  return { status: res.status, json: await res.json() };
}
const starts = () => (inserted ?? []).map((r) => r.starts_at);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  duration = 60; inserted = null; insertCalls = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.useRealTimers());

describe("Zurich wall-clock -> UTC across DST", () => {
  it("winter (CET, +1) and summer (CEST, +2) Sundays shift 08:00 by one hour", async () => {
    vi.setSystemTime(new Date("2026-03-18T00:00:00Z")); // week of Mon 16 Mar; Sun 22 Mar is still CET
    await post({ sun: { start: "08:00", end: "09:00" } });
    expect(starts()).toEqual(["2026-03-22T07:00:00.000Z"]);
    vi.setSystemTime(new Date("2026-07-15T00:00:00Z")); // Sun 19 Jul, CEST
    await post({ sun: { start: "08:00", end: "09:00" } });
    expect(starts()).toEqual(["2026-07-19T06:00:00.000Z"]);
  });

  it("last Sunday of March (clocks forward, 23h day): a 00:00-06:00 window has 5 hourly slots, not 6", async () => {
    vi.setSystemTime(new Date("2026-03-25T00:00:00Z")); // Sun 29 Mar 2026
    const r = await post({ sun: { start: "00:00", end: "06:00" } });
    expect(r.status).toBe(201);
    expect(starts()).toEqual([
      "2026-03-28T23:00:00.000Z", // 00:00 CET
      "2026-03-29T00:00:00.000Z", // 01:00 CET
      "2026-03-29T01:00:00.000Z", // 03:00 CEST (02:00-03:00 does not exist)
      "2026-03-29T02:00:00.000Z",
      "2026-03-29T03:00:00.000Z",
    ]);
    expect(inserted![4].ends_at).toBe("2026-03-29T04:00:00.000Z"); // 06:00 CEST
  });

  it("last Sunday of October (clocks back, 25h day): a 00:00-06:00 window has 7 hourly slots, not 6", async () => {
    vi.setSystemTime(new Date("2026-10-21T00:00:00Z")); // Sun 25 Oct 2026
    const r = await post({ sun: { start: "00:00", end: "06:00" } });
    expect(r.status).toBe(201);
    expect(starts()).toEqual([
      "2026-10-24T22:00:00.000Z", // 00:00 CEST
      "2026-10-24T23:00:00.000Z", // 01:00 CEST
      "2026-10-25T00:00:00.000Z", // 02:00 CEST
      "2026-10-25T01:00:00.000Z", // 02:00 CET (the repeated hour)
      "2026-10-25T02:00:00.000Z",
      "2026-10-25T03:00:00.000Z",
      "2026-10-25T04:00:00.000Z",
    ]);
    expect(inserted![6].ends_at).toBe("2026-10-25T05:00:00.000Z"); // 06:00 CET
  });

  it("an ordinary 24h Sunday has 6 slots (contrast)", async () => {
    vi.setSystemTime(new Date("2026-03-18T00:00:00Z")); // Sun 22 Mar
    await post({ sun: { start: "00:00", end: "06:00" } });
    expect(inserted).toHaveLength(6);
  });
});

describe("slot loop", () => {
  it("keeps a slot only when it fits: a 09:00-10:30 window with a 60 min service yields one slot", async () => {
    vi.setSystemTime(new Date("2026-07-15T00:00:00Z"));
    await post({ sun: { start: "09:00", end: "10:30" } });
    expect(starts()).toEqual(["2026-07-19T07:00:00.000Z"]);
    expect(inserted![0].ends_at).toBe("2026-07-19T08:00:00.000Z");
  });

  it("a slot ending exactly at the window end is kept", async () => {
    vi.setSystemTime(new Date("2026-07-15T00:00:00Z"));
    await post({ sun: { start: "09:00", end: "11:00" } });
    expect(starts()).toEqual(["2026-07-19T07:00:00.000Z", "2026-07-19T08:00:00.000Z"]);
  });

  it("a window shorter than the service creates nothing and never writes", async () => {
    vi.setSystemTime(new Date("2026-07-15T00:00:00Z"));
    const r = await post({ sun: { start: "09:00", end: "09:30" } });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ created: 0, slots: [] });
    expect(insertCalls).toBe(0);
  });

  it("skips slots already in the past but keeps one starting exactly now", async () => {
    vi.setSystemTime(new Date("2026-03-29T03:00:00Z")); // Sun 29 Mar, 05:00 CEST
    await post({ sun: { start: "00:00", end: "06:00" } });
    expect(starts()).toEqual(["2026-03-29T03:00:00.000Z"]);
  });

  it("a null service duration falls back to 60 minutes", async () => {
    duration = null;
    vi.setSystemTime(new Date("2026-07-15T00:00:00Z"));
    await post({ sun: { start: "09:00", end: "11:00" } });
    expect(inserted).toHaveLength(2);
  });

  it.each([0, -30])("a service duration of %i is 400 VALIDATION_ERROR and writes nothing", async (d) => {
    duration = d;
    vi.setSystemTime(new Date("2026-07-15T00:00:00Z"));
    const r = await post({ sun: { start: "09:00", end: "11:00" } });
    expect(r.status).toBe(400);
    expect(r.json.code).toBe("VALIDATION_ERROR");
    expect(insertCalls).toBe(0);
  });
});
