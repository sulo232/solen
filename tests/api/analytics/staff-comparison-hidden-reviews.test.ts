import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// A review hidden by moderation must not count toward the stylist's average.
const STAFF = "33333333-3333-4333-8333-333333333333";
const reviews = [
  { staff_member_id: STAFF, rating: 5, salon_id: "salon-a", is_hidden: false },
  { staff_member_id: STAFF, rating: 3, salon_id: "salon-a", is_hidden: false },
  { staff_member_id: STAFF, rating: 1, salon_id: "salon-a", is_hidden: true },
];

function admin() {
  return {
    from(table: string) {
      const filters: [string, unknown][] = [];
      const q: any = {
        select: () => q, gte: () => q, lte: () => q,
        eq: (k: string, v: unknown) => { filters.push([k, v]); return q; },
        in: () => q,
        single: async () => ({ data: table === "salons" ? { owner_id: "owner" } : { role: "user" }, error: null }),
        then: (res: any, rej: any) => {
          const rows = table === "staff_members" ? [{ id: STAFF, name: "Ada", avatar_url: null }]
            : table === "reviews" ? reviews.filter((r: any) => filters.every(([k, v]) => r[k] === v)) : [];
          return Promise.resolve({ data: rows, error: null }).then(res, rej);
        },
      };
      return q;
    },
  };
}

vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) } }),
  createAdminSupabaseClient: () => admin(),
}));

import { GET } from "@/app/api/analytics/staff-comparison/route";

describe("GET /api/analytics/staff-comparison rating", () => {
  it("ignores a hidden review", async () => {
    const res = await GET(new NextRequest("http://localhost/api/analytics/staff-comparison?salon_id=salon-a"));
    expect((await res.json()).staff[0]).toMatchObject({ avg_rating: 4, total_reviews: 2 });
  });
});
