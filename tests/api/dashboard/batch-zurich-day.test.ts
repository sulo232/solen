// POST /api/dashboard/batch: "today" and "this month" are Zurich civil dates, not UTC/runtime-local ones.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const SALON = "11111111-1111-4111-8111-111111111111";
const h = vi.hoisted(() => ({ bounds: {} as Record<string, string>, since: "" }));
vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: vi.fn(async () => null), generalLimiter: {} }));
vi.mock("@/lib/auth/require", () => ({ requireSalonAccess: vi.fn(async () => ({ via: "owner" })) }));
vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) } }),
  createAdminSupabaseClient: () => {
    const b: any = {
      select: () => b,
      eq: () => b,
      gte: (_c: string, v: string) => ((h.bounds.gte = v), b),
      lt: (_c: string, v: string) => ((h.bounds.lt = v), b),
      lte: (_c: string, v: string) => ((h.bounds.lte = v), b),
      then: (res: (v: unknown) => unknown) => Promise.resolve({ count: 0, error: null }).then(res),
    };
    return {
      from: () => b,
      rpc: async (_n: string, args: { p_since: string }) => ((h.since = args.p_since), { data: 0, error: null }),
    };
  },
}));

import { POST } from "@/app/api/dashboard/batch/route";

const post = () =>
  POST(new NextRequest("http://x/api/dashboard/batch", { method: "POST", body: JSON.stringify({ salonId: SALON, requests: ["bookings_today", "revenue_month"] }) }));

describe("dashboard batch Zurich day and month", () => {
  beforeEach(() => { h.bounds = {}; h.since = ""; vi.useFakeTimers(); });
  afterEach(() => vi.useRealTimers());

  it("00:30 Zurich on 1 Dec counts 1 Dec and the December month", async () => {
    vi.setSystemTime(new Date("2026-11-30T23:30:00Z")); // 00:30 Zurich, 2026-12-01 (UTC+1)
    expect((await post()).status).toBe(200);
    expect(h.bounds).toEqual({ gte: "2026-11-30T23:00:00.000Z", lt: "2026-12-01T23:00:00.000Z" });
    expect(h.since).toBe("2026-11-30T23:00:00.000Z");
  });

  it("summer day uses the UTC+2 midnight", async () => {
    vi.setSystemTime(new Date("2026-07-15T10:00:00Z"));
    await post();
    expect(h.bounds).toEqual({ gte: "2026-07-14T22:00:00.000Z", lt: "2026-07-15T22:00:00.000Z" });
    expect(h.since).toBe("2026-06-30T22:00:00.000Z");
  });
});
