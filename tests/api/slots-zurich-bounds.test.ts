// GET /api/slots (public reader): day windows are Zurich midnights, DST-correct, not UTC midnights.
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const bounds: { gte?: string; lt?: string } = {};
function builder() {
  const b: any = {
    select: () => b,
    eq: () => b,
    order: () => b,
    limit: () => b,
    gte: (_c: string, v: string) => ((bounds.gte = v), b),
    lt: (_c: string, v: string) => ((bounds.lt = v), b),
    then: (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res),
  };
  return b;
}
vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: async () => ({ from: () => builder(), rpc: vi.fn() }),
  createAdminSupabaseClient: vi.fn(),
}));
vi.mock("@/lib/auth/require", () => ({ requireSalonAccess: vi.fn() }));
vi.mock("@/lib/ratelimit", () => ({ generalLimiter: {}, getClientIp: () => "1.2.3.4", applyRateLimit: vi.fn(async () => null) }));

import { GET } from "@/app/api/slots/route";

const get = (qs: string) => GET(new NextRequest(`http://x/api/slots?salon_id=s1&${qs}`));

describe("GET /api/slots Zurich day bounds", () => {
  it.each([
    ["date=2026-12-01", "2026-11-30T23:00:00.000Z", "2026-12-01T23:00:00.000Z"], // winter, UTC+1
    ["date=2026-07-01", "2026-06-30T22:00:00.000Z", "2026-07-01T22:00:00.000Z"], // summer, UTC+2
    ["date=2026-03-29", "2026-03-28T23:00:00.000Z", "2026-03-29T22:00:00.000Z"], // spring-forward: 23h day
    ["date=2026-10-25", "2026-10-24T22:00:00.000Z", "2026-10-25T23:00:00.000Z"], // fall-back: 25h day
    ["week=2026-10-19", "2026-10-18T22:00:00.000Z", "2026-10-25T23:00:00.000Z"], // week across fall-back
    ["from=2026-03-28&to=2026-03-30", "2026-03-27T23:00:00.000Z", "2026-03-30T22:00:00.000Z"],
  ])("%s reads [%s, %s)", async (qs, gte, lt) => {
    const res = await get(qs);
    expect(res.status).toBe(200);
    expect(bounds).toEqual({ gte, lt });
  });

  it.each(["date=2026-02-30", "date=garbage", "week=2026-13-01"])("rejects %s with 400", async (qs) => {
    expect((await get(qs)).status).toBe(400);
  });
});
