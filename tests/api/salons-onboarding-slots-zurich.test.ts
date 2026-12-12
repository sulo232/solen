// POST /api/salons: the onboarding availability template is Zurich wall-clock on Zurich civil days.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ slots: [] as { starts_at: string; ends_at: string }[] }));
function builder(table: string) {
  const single = table === "salons" ? { data: { id: "salon1" }, error: null } : { data: null, error: null };
  const list = table === "services" ? { data: [{ id: "svc1" }], error: null } : { data: [], error: null };
  const b: any = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === "then") return (res: (v: unknown) => unknown) => Promise.resolve(list).then(res);
        if (prop === "single" || prop === "maybeSingle") return () => Promise.resolve(single);
        if (prop === "insert" && table === "availability_slots")
          return (rows: { starts_at: string; ends_at: string }[]) => (h.slots.push(...rows), Promise.resolve({ error: null }));
        return () => b;
      },
    },
  );
  return b;
}
const client = {
  auth: { getUser: async () => ({ data: { user: { id: "owner", email: "o@x.ch" } } }) },
  from: (t: string) => builder(t),
  rpc: async () => ({ data: null, error: null }),
};
vi.mock("@/lib/supabase", () => ({ createServerSupabaseClient: async () => client, createAdminSupabaseClient: () => client }));
vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: async () => null, generalLimiter: {}, authLimiter: {}, getClientIp: () => "ip" }));
vi.mock("@/lib/feature-flags", () => ({ checkFeatureEnabled: async () => null, checkUserBanned: async () => null }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(async () => ({})) }));
vi.mock("@/lib/ai/translate", () => ({ autoTranslateDescription: vi.fn(async () => "") }));
vi.mock("@/lib/search/embeddings", () => ({ generateEmbedding: vi.fn(async () => null) }));

import { POST } from "@/app/api/salons/route";

const create = (availability_template: Record<string, unknown> = { mon: { start: "09:00", end: "10:00" } }) =>
  POST(new NextRequest("http://x/api/salons", {
    method: "POST",
    body: JSON.stringify({
      name: "Fixture Salon", email: "s@x.ch", categories: ["coiffeur"], city: "basel", address: "Fixturestrasse 1",
      services: [{ name_de: "Schnitt", duration_minutes: 30, price: 50 }],
      availability_template,
    }),
  }));

describe("POST /api/salons onboarding slots", () => {
  beforeEach(() => { h.slots = []; vi.useFakeTimers({ toFake: ["Date"] }); });
  afterEach(() => vi.useRealTimers());

  it("Monday 09:00-10:00 Zurich becomes 08:00-09:00Z in winter and 07:00-08:00Z in summer", async () => {
    // Sunday 2026-03-22 23:30Z = Monday 00:30 Zurich; the 14 days include Mon 03-23 (UTC+1) and Mon 03-30 (UTC+2).
    vi.setSystemTime(new Date("2026-03-22T23:30:00Z"));
    const res = await create();
    expect(res.status).toBeLessThan(300);
    expect(h.slots.map((s) => [s.starts_at, s.ends_at])).toEqual([
      ["2026-03-23T08:00:00.000Z", "2026-03-23T08:30:00.000Z"],
      ["2026-03-23T08:30:00.000Z", "2026-03-23T09:00:00.000Z"],
      ["2026-03-30T07:00:00.000Z", "2026-03-30T07:30:00.000Z"],
      ["2026-03-30T07:30:00.000Z", "2026-03-30T08:00:00.000Z"],
    ]);
  });

  it("day 0 is the Zurich date when UTC is still the day before", async () => {
    // 23:30Z Sunday is Monday in Zurich: Sundays in the 14 days are 03-29 and 04-05, not 03-22.
    vi.setSystemTime(new Date("2026-03-22T23:30:00Z"));
    await create({ sun: { start: "09:00", end: "09:30" } });
    expect(h.slots.map((s) => s.starts_at)).toEqual(["2026-03-29T07:00:00.000Z", "2026-04-05T07:00:00.000Z"]);
  });

  it("an out-of-range template time skips that day instead of failing the created salon", async () => {
    vi.setSystemTime(new Date("2026-03-22T23:30:00Z"));
    const res = await create({ mon: { start: "25:30", end: "26:00" }, sun: { start: "09:00", end: "09:30" } });
    expect(res.status).toBeLessThan(300);
    expect(h.slots.map((s) => s.starts_at)).toEqual(["2026-03-29T07:00:00.000Z", "2026-04-05T07:00:00.000Z"]);
  });
});
