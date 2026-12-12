import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// A review may only name a stylist who works at the reviewed salon. The fake client filters
// staff_members by the eq() calls the route really makes, so a missing salon filter in the
// route lets a foreign stylist through (the failure these tests exist to catch).
const SALON = "11111111-1111-4111-8111-111111111111";
const OTHER_SALON = "22222222-2222-4222-8222-222222222222";
const OWN_STYLIST = "33333333-3333-4333-8333-333333333333";
const FOREIGN_STYLIST = "44444444-4444-4444-8444-444444444444";
const BOOKING = "55555555-5555-4555-8555-555555555555";

const state = vi.hoisted(() => ({
  inserts: [] as Record<string, unknown>[],
  staff: [] as { id: string; salon_id: string }[],
  bookings: [] as Record<string, unknown>[],
}));

function client() {
  return {
    from(table: string) {
      const filters: Record<string, unknown> = {};
      let mode: "select" | "insert" = "select";
      let row: Record<string, unknown> | null = null;
      const rows = () => {
        const src = table === "staff_members" ? state.staff : table === "bookings" ? state.bookings
          : table === "salons" ? [{ id: SALON }] : [];
        return src.filter((r: any) => Object.entries(filters).every(([k, v]) => r[k] === v));
      };
      const q: any = {
        select: () => q,
        insert: (value: Record<string, unknown>) => { mode = "insert"; row = value; state.inserts.push(value); return q; },
        eq: (k: string, v: unknown) => { filters[k] = v; return q; },
        is: () => q, limit: () => q, delete: () => q, update: () => q,
        single: async () => ({ data: mode === "insert" ? { id: "review-1", ...row } : rows()[0] ?? null, error: null }),
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        then: (res: any, rej: any) => Promise.resolve({ data: mode === "insert" ? null : rows(), error: null }).then(res, rej),
      };
      return q;
    },
  };
}

vi.mock("@/lib/supabase", () => ({ createAdminSupabaseClient: () => client() }));
vi.mock("@/lib/auth/request-user", () => ({ resolveRequestUser: async () => ({ user: { id: "user-1" }, supabase: client() }) }));
vi.mock("@/lib/feature-flags", () => ({ checkFeatureEnabled: async () => null, checkUserBanned: async () => null }));
vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: async () => null, generalLimiter: {}, bearerVerifyLimiter: {}, getClientIp: () => "ip" }));
vi.mock("@/lib/automod", () => ({ checkReview: async () => ({ flagged: false, hidden: false, reason: null }) }));
vi.mock("@/lib/posthog-server", () => ({ trackServerEvent: async () => {} }));
vi.mock("@/lib/env", () => ({ getAppUrl: () => "http://localhost", getServerEnv: () => ({ CRON_SECRET: "" }) }));

import { POST } from "@/app/api/reviews/route";

const post = (body: Record<string, unknown>) =>
  POST(new NextRequest("http://localhost/api/reviews", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  state.inserts = [];
  state.staff = [{ id: OWN_STYLIST, salon_id: SALON }, { id: FOREIGN_STYLIST, salon_id: OTHER_SALON }];
  state.bookings = [];
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null)));
});

describe("POST /api/reviews stylist must work at the reviewed salon", () => {
  it("refuses a stylist of another salon with 400 and writes nothing", async () => {
    const res = await post({ salon_id: SALON, rating: 5, staff_member_id: FOREIGN_STYLIST });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("STYLIST_NOT_IN_SALON");
    expect(state.inserts).toHaveLength(0);
  });

  it("refuses an unknown stylist id the same way", async () => {
    const res = await post({ salon_id: SALON, rating: 5, staff_member_id: "66666666-6666-4666-8666-666666666666" });
    expect(res.status).toBe(400);
    expect(state.inserts).toHaveLength(0);
  });

  it("accepts a stylist of the reviewed salon", async () => {
    const res = await post({ salon_id: SALON, rating: 5, staff_member_id: OWN_STYLIST });
    expect(res.status).toBe(201);
    expect(state.inserts).toEqual([expect.objectContaining({ salon_id: SALON, staff_member_id: OWN_STYLIST })]);
  });

  it("accepts a review with no stylist", async () => {
    const res = await post({ salon_id: SALON, rating: 4 });
    expect(res.status).toBe(201);
    expect(state.inserts).toEqual([expect.objectContaining({ salon_id: SALON, staff_member_id: null })]);
  });

  it("with a booking the booking's stylist wins and a foreign body stylist is ignored", async () => {
    state.bookings = [{ id: BOOKING, user_id: "user-1", salon_id: SALON, staff_member_id: OWN_STYLIST }];
    const res = await post({ booking_id: BOOKING, rating: 5, staff_member_id: FOREIGN_STYLIST });
    expect(res.status).toBe(201);
    expect(state.inserts).toEqual([expect.objectContaining({ salon_id: SALON, staff_member_id: OWN_STYLIST })]);
  });

  it("with a booking whose stylist is from another salon, stores the review without a stylist", async () => {
    state.bookings = [{ id: BOOKING, user_id: "user-1", salon_id: SALON, staff_member_id: FOREIGN_STYLIST }];
    const res = await post({ booking_id: BOOKING, rating: 5 });
    expect(res.status).toBe(201);
    expect(state.inserts).toEqual([expect.objectContaining({ salon_id: SALON, staff_member_id: null })]);
  });
});
