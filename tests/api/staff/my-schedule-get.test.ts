// GET /api/staff/my-schedule: upcoming time off is cut at the Zurich date, and read errors surface instead of an empty list.
process.env.TZ = "UTC";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const state: { gte?: string; failTable?: string } = {};
function builder(table: string) {
  const b: any = {
    select: () => b,
    eq: () => b,
    order: () => b,
    gte: (_c: string, v: string) => ((state.gte = v), b),
    single: () => Promise.resolve({ data: { id: "st1", salon_id: "s1" }, error: null }),
    then: (res: (v: unknown) => unknown) =>
      Promise.resolve(state.failTable === table ? { data: null, error: { message: "boom" } } : { data: [], error: null }).then(res),
  };
  return b;
}
vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (t: string) => builder(t),
  }),
}));
vi.mock("@/lib/ratelimit", () => ({ generalLimiter: {}, applyRateLimit: vi.fn(async () => null) }));

import { GET } from "@/app/api/staff/my-schedule/route";
const get = () => GET(new NextRequest("http://x/api/staff/my-schedule"));

describe("GET /api/staff/my-schedule", () => {
  beforeEach(() => { state.gte = undefined; state.failTable = undefined; vi.useFakeTimers(); });
  afterEach(() => vi.useRealTimers());

  it("keeps time off ending today in Zurich at 00:30 (UTC is still yesterday)", async () => {
    vi.setSystemTime(new Date("2026-07-15T22:30:00Z")); // 00:30 on 16 Jul in Zurich
    const res = await get();
    expect(res.status).toBe(200);
    expect(state.gte).toBe("2026-07-16");
  });

  it.each(["staff_time_off", "staff_breaks"])("returns 500 when %s cannot be read", async (table) => {
    vi.setSystemTime(new Date("2026-07-15T10:00:00Z"));
    state.failTable = table;
    expect((await get()).status).toBe(500);
  });
});
