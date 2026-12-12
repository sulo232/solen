// GET /api/analytics/salon/[id]: from/to, the daily series and the heatmap use Zurich time, not the UTC runtime's.
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

process.env.TZ = "UTC"; // production runtime zone

const h = vi.hoisted(() => ({ filters: [] as Record<string, unknown>[] }));
// Sunday 2026-07-05 23:30 Zurich and Monday 2026-07-06 00:30 Zurich (both stored as UTC).
const bookings = [
  { id: "a", user_id: "u1", service_id: null, starts_at: "2026-07-05T21:30:00Z", status: "completed", price_paid: 50 },
  { id: "b", user_id: "u2", service_id: null, starts_at: "2026-07-05T22:30:00Z", status: "completed", price_paid: 70 },
];
vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      const f: Record<string, unknown> = { table };
      const q: any = {
        select: () => q, single: () => q, maybeSingle: () => q, in: () => q,
        eq: (c: string, v: unknown) => ((f[`eq:${c}`] = v), q),
        gte: (c: string, v: unknown) => ((f[`gte:${c}`] = v), q),
        lte: (c: string, v: unknown) => ((f[`lte:${c}`] = v), q),
        lt: (c: string, v: unknown) => ((f[`lt:${c}`] = v), q),
        then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => {
          h.filters.push(f);
          const first = table === "bookings" && f["gte:starts_at"] && f["lte:starts_at"] && !h.filters.some((x) => x !== f && x.table === "bookings" && x["gte:starts_at"]);
          return Promise.resolve({ data: first ? bookings : table === "salons" ? null : [], error: null }).then(res, rej);
        },
      };
      return q;
    },
  }),
  createServerSupabaseClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) } }),
}));
vi.mock("@/lib/auth/require", () => ({ requireSalonAccess: async () => ({ via: "owner" }) }));
vi.mock("@/lib/posthog-api", () => ({ fetchPostHogProfileViews: async () => 0 }));
vi.mock("@/lib/dashboard-advice", () => ({ ADVICE_WINDOW_WEEKS: 8, computeDashboardAdvice: () => null }));

import { GET } from "@/app/api/analytics/salon/[id]/route";

describe("salon analytics Zurich buckets", () => {
  it("from/to read the Zurich days and bookings land on their Zurich day, weekday and hour", async () => {
    const res = await GET(new NextRequest("http://x/api/analytics/salon/s1?from=2026-07-05&to=2026-07-06"), { params: Promise.resolve({ id: "s1" }) });
    expect(res.status).toBe(200);
    const json = await res.json();
    const current = h.filters.find((f) => f.table === "bookings" && f["gte:starts_at"])!;
    expect([current["gte:starts_at"], current["lte:starts_at"]]).toEqual(["2026-07-04T22:00:00.000Z", "2026-07-06T21:59:59.999Z"]);
    const pre = h.filters.find((f) => f.table === "salon_analytics")!;
    expect([pre["eq:period_start"], pre["eq:period_end"]]).toEqual(["2026-07-05", "2026-07-06"]);
    expect(json.daily.map((d: { date: string; bookings: number }) => [d.date, d.bookings])).toEqual([["2026-07-05", 1], ["2026-07-06", 1]]);
    expect(json.peak_hours_heatmap).toEqual({ "0": { "23": 1 }, "1": { "0": 1 } }); // Sun 23h, Mon 0h
  });

  it.each(["from=2026-02-30", "to=2026-13-01", "to=2026-7-5", "from=garbage"])("rejects %s with 400", async (qs) => {
    const res = await GET(new NextRequest(`http://x/api/analytics/salon/s1?${qs}`), { params: Promise.resolve({ id: "s1" }) });
    expect(res.status).toBe(400);
  });
});
