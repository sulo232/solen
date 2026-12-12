// rebooking-nudge: the candidate read is bounded and chunked, and a failed read behind the
// sent-once guard must send NOTHING (an empty "already nudged" set would re-nudge everyone)
// and reach `errors` so withCronRun goes red.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_name: string, fn: () => Promise<unknown>) => Response.json(await fn()),
}));
const sendEmail = vi.fn(() => Promise.resolve());
vi.mock("@/lib/email", () => ({ sendEmail: (...a: unknown[]) => (sendEmail as any)(...a), rebookingNudge: vi.fn(() => ({})) }));

type Err = { message: string } | null;
let bookings: { user_id: string; salon_id: string; starts_at: string }[] = [];
let bookingsError: Err = null;
let recent: string[] = []; // users with a recent or upcoming active booking (the "gte starts_at" read)
let recentStatuses: string[] = [];
let recentFill = 0; // >0: the recent read returns this many rows (row-cap / bound case)
let nudged: string[] = [];
let nudgedError: Err = null;
let insertError: Err = null;
let inLens: number[] = [];
let inIds: unknown[] = [];
let inserted: unknown[] = [];

const mk = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ user_id: `u${i}`, salon_id: "s", starts_at: "2026-09-01T10:00:00Z" }));

function bookingsChain() {
  let limit = Infinity;
  let recentRead = false;
  const chain: any = {};
  for (const m of ["select", "eq", "lt", "order"]) chain[m] = () => chain;
  chain.in = (col: string, vals: string[]) => { if (col === "status") recentStatuses = vals; return chain; };
  // The recent-booking guard read filters with .gte("starts_at", cutoff); the candidate read does not.
  chain.gte = () => { recentRead = true; return chain; };
  chain.limit = (n: number) => { limit = n; return chain; };
  const result = (a: number, b: number) =>
    Promise.resolve(bookingsError ? { data: null, error: bookingsError } : { data: bookings.slice(a, b + 1), error: null });
  const recentRows = () => [...Array.from({ length: recentFill }, (_, i) => `r${i}`), ...recent].map((user_id) => ({ user_id }));
  chain.range = (a: number, b: number) =>
    recentRead ? Promise.resolve({ data: recentRows().slice(a, b + 1), error: null }) : result(a, b);
  chain.then = (ok: any, bad: any) =>
    (recentRead ? Promise.resolve({ data: recent.map((user_id) => ({ user_id })), error: null }) : result(0, limit - 1)).then(ok, bad);
  return chain;
}
// A lookup builder that records every .in() list length and resolves per table.
function lookup(result: () => { data: unknown; error: Err }) {
  const b = makeQueryBuilder(result() as any);
  const origIn = b.in;
  b.in = vi.fn((col: string, ids: string[]) => { inLens.push(ids.length); inIds.push(...ids); return origIn(col, ids); });
  return b;
}

vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      if (table === "bookings") return { select: () => bookingsChain() };
      if (table === "notification_preferences")
        return { select: () => lookup(() => ({ data: bookings.map((b) => ({ user_id: b.user_id, deals_enabled: true, rebooking_enabled: true })), error: null })) };
      if (table === "profiles")
        return { select: () => lookup(() => ({ data: bookings.map((b) => ({ id: b.user_id, email: `${b.user_id}@x.ch`, locale: "de" })), error: null })) };
      // notifications: select = sent-once guard, insert = record
      return {
        select: () => lookup(() => ({ data: nudged.map((user_id) => ({ user_id })), error: nudgedError })),
        insert: (rows: unknown[]) => { inserted.push(...rows); return makeQueryBuilder({ data: null, error: insertError }); },
      };
    },
  }),
}));

import { GET } from "@/app/api/cron/rebooking-nudge/route";

async function run() {
  const res = await GET(new NextRequest("http://localhost/api/cron/rebooking-nudge", { headers: { authorization: "Bearer secret" } }));
  return (await res.json()) as { sent: number; errors: string[] };
}

beforeEach(() => {
  bookings = []; bookingsError = null; recent = []; recentFill = 0; recentStatuses = []; nudged = []; nudgedError = null; insertError = null;
  inLens = []; inIds = []; inserted = []; sendEmail.mockClear();
});

describe("rebooking-nudge bounds and read errors", () => {
  it("control: 3 candidates nudged once, recorded, no errors", async () => {
    bookings = mk(3);
    const body = await run();
    expect(body).toEqual({ sent: 3, errors: [], processed: 3 });
    expect(inserted).toHaveLength(3);
  });

  it("already-nudged user is not nudged again", async () => {
    bookings = mk(3);
    nudged = ["u1"];
    const body = await run();
    expect(body.sent).toBe(2);
    expect(inserted.map((r: any) => r.user_id)).not.toContain("u1");
  });

  it("sent-once guard read fails: nothing is sent and the run goes red", async () => {
    bookings = mk(3);
    nudgedError = { message: "guard read boom" };
    const body = await run();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(body.sent).toBe(0);
    expect(body.errors.join(" ")).toContain("guard read boom");
  });

  it("candidate read fails: reported, nothing sent", async () => {
    bookings = mk(3);
    bookingsError = { message: "cand boom" };
    const body = await run();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(body.errors.join(" ")).toContain("cand boom");
  });

  it("3100 candidates: read is bounded at 3000, reported, IN-lists stay chunked", async () => {
    bookings = mk(3100);
    const body = await run();
    expect(body.sent).toBe(3000);
    expect(body.errors.join(" ")).toContain("page bound");
    expect(Math.max(...inLens)).toBeLessThanOrEqual(100);
  });

  it("notifications insert fails: reported (the guard row is what stops tomorrow's repeat)", async () => {
    bookings = mk(2);
    insertError = { message: "insert boom" };
    const body = await run();
    expect(body.errors.join(" ")).toContain("insert boom");
  });
});

describe("rebooking-nudge guest bookings", () => {
  it("a null user_id (guest booking) never reaches an .in() list; real users still nudged", async () => {
    bookings = [{ user_id: null as any, salon_id: "s", starts_at: "2026-09-01T10:00:00Z" }, ...mk(2)];
    const body = await run();
    expect(inIds).not.toContain(null);
    expect(inIds.length).toBeGreaterThan(0);
    expect(body.sent).toBe(2);
  });
});

describe("rebooking-nudge only nudges customers whose latest booking is old", () => {
  // The candidate read returns the OLD completed bookings (starts_at < cutoff); `recent` is what the
  // second read finds for the same users at/after the cutoff.
  it("old completed + a recent completed booking: not nudged", async () => {
    bookings = mk(1);
    recent = ["u0"];
    const body = await run();
    expect(body.sent).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("the recent read counts upcoming confirmed/pending and completed, not cancelled or no-show", async () => {
    bookings = mk(1);
    await run();
    expect(recentStatuses).toEqual(expect.arrayContaining(["confirmed", "pending", "completed"]));
    expect(recentStatuses).not.toContain("cancelled");
    expect(recentStatuses).not.toContain("no_show");
  });

  it("old completed only: nudged; a different user with a recent booking is skipped", async () => {
    bookings = mk(2);
    recent = ["u1"];
    const body = await run();
    expect(body.sent).toBe(1);
    expect(inserted.map((r: any) => r.user_id)).toEqual(["u0"]);
  });
});

describe("rebooking-nudge recent-booking guard is paged", () => {
  it("more recent bookings than the page bound: nothing sent, reported", async () => {
    bookings = mk(3);
    recentFill = 5000; // 5 full pages of 1000: may be more, so the guard is incomplete
    const res = await run();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(res.sent).toBe(0);
    expect(res.errors.join(" ")).toContain("recent-booking read hit its page bound");
  });
  it("an active user's row on the second page still stops their nudge", async () => {
    bookings = mk(3);
    recentFill = 1500;
    recent = ["u0"]; // row 1501, i.e. page 2 of 1000
    const res = await run();
    expect(res.errors).toEqual([]);
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });
});
