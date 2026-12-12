import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The stylist stats must not count a review written for another salon that names this stylist.
const STAFF = "33333333-3333-4333-8333-333333333333";
const state = vi.hoisted(() => ({
  reviews: [
    { rating: 5, salon_id: "salon-a", is_hidden: false },
    { rating: 3, salon_id: "salon-a", is_hidden: false },
    { rating: 1, salon_id: "salon-b", is_hidden: false },
    { rating: 1, salon_id: "salon-a", is_hidden: true },
  ],
}));

function admin() {
  return {
    from(table: string) {
      const filters: [string, unknown][] = [];
      const q: any = {
        select: () => q,
        eq: (k: string, v: unknown) => { filters.push([k, v]); return q; },
        gte: () => q, lte: () => q,
        single: async () => ({
          data: table === "staff_members" ? { id: STAFF, salon_id: "salon-a", name: "Ada", user_id: "owner" }
            : table === "salons" ? { owner_id: "owner" } : { role: "user" },
          error: null,
        }),
        then: (res: any, rej: any) => {
          const rows = table === "reviews"
            ? state.reviews.filter((r: any) => filters.every(([k, v]) => k === "staff_member_id" || r[k] === v))
            : [];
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

import { GET } from "@/app/api/analytics/staff/[id]/route";

describe("GET /api/analytics/staff/[id] rating", () => {
  it("ignores a review written for another salon and a hidden one", async () => {
    const res = await GET(new NextRequest(`http://localhost/api/analytics/staff/${STAFF}`), { params: Promise.resolve({ id: STAFF }) });
    expect(await res.json()).toMatchObject({ avg_rating: 4, total_reviews: 2 });
  });
});
