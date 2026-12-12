// GET /api/dashboard/walkin-analytics: trend days and the hourly breakdown use Zurich time, not the UTC runtime's.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

process.env.TZ = "UTC"; // production runtime zone

const rows = [
  { status: "completed", joined_at: "2026-07-15T22:10:00Z", started_at: null, completed_at: null }, // 00:10 Zurich, 16 Jul
  { status: "completed", joined_at: "2026-07-16T07:05:00Z", started_at: null, completed_at: null }, // 09:05 Zurich, 16 Jul
];
vi.mock("@/lib/auth/require", () => ({ requireSalonAccess: async () => ({ via: "owner" }) }));
vi.mock("@/lib/barber/walkin-ticket", () => ({ recentAvgServiceMinutes: async () => 0 }));
vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: () => {
      const f: { gte?: string; lte?: string } = {};
      const b: any = {
        select: () => b, eq: () => b, is: () => b, in: () => b,
        gte: (_c: string, v: string) => ((f.gte = v), b),
        lte: (_c: string, v: string) => ((f.lte = v), b),
        then: (res: (v: unknown) => unknown) =>
          Promise.resolve({
            data: rows.filter((r) => (!f.gte || r.joined_at >= f.gte) && (!f.lte || r.joined_at <= f.lte)),
            count: 0,
            error: null,
          }).then(res),
      };
      return b;
    },
  }),
}));

import { GET } from "@/app/api/dashboard/walkin-analytics/route";

describe("walk-in analytics Zurich days and hours", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-07-16T12:00:00Z")); });
  afterEach(() => vi.useRealTimers());

  it("a 00:10 Zurich walk-in counts on that Zurich day and hours are Zurich hours", async () => {
    const res = await GET(new Request("http://x/api/dashboard/walkin-analytics?salon_id=s1&period=week&breakdown=hourly"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.trends.walkins).toEqual([0, 0, 0, 0, 0, 0, 2]); // last entry is 16 Jul
    expect(json.hourly).toEqual([{ hour: 9, count: 1 }]); // 00:10 is outside 8-20; 09:05 is hour 9, not UTC 7
  });
});
