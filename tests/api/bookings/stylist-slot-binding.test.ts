import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// POST /api/bookings with an explicit slot_id: the booking's stylist must be the slot's own
// stylist. checkSalonAcceptsBooking is mocked to answer 418, the first thing after the stylist
// check, so a request that gets past the check is told apart from one refused by it.
const SALON = "11111111-1111-4111-8111-111111111111";
const SLOT = "22222222-2222-4222-8222-222222222222";
const SERVICE = "33333333-3333-4333-8333-333333333333";
const OWN = "44444444-4444-4444-8444-444444444444";
const OTHER_SALON_STYLIST = "55555555-5555-4555-8555-555555555555";
const SAME_SALON_OTHER_STYLIST = "66666666-6666-4666-8666-666666666666";

const state = vi.hoisted(() => ({
  slotStaff: null as string | null,
  staff: [] as { id: string; salon_id: string }[],
}));

function client() {
  return {
    from(table: string) {
      const filters: Record<string, unknown> = {};
      const rows = () => {
        if (table === "availability_slots") {
          return [{ id: "22222222-2222-4222-8222-222222222222", salon_id: "11111111-1111-4111-8111-111111111111",
            service_id: "33333333-3333-4333-8333-333333333333", starts_at: "2030-01-01T10:00:00Z", ends_at: "2030-01-01T11:00:00Z",
            staff_member_id: state.slotStaff, status: "available", price_override: null, salons: { auto_assign_method: "manual" }, services: { price: 50 } }];
        }
        if (table === "staff_members") return state.staff.filter((r: any) => Object.entries(filters).every(([k, v]) => r[k] === v));
        return [];
      };
      const q: any = {
        select: () => q, order: () => q, limit: () => q, in: () => q,
        eq: (k: string, v: unknown) => { filters[k] = v; return q; },
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        single: async () => ({ data: rows()[0] ?? null, error: null }),
        then: (res: any, rej: any) => Promise.resolve({ data: rows(), error: null }).then(res, rej),
      };
      return q;
    },
  };
}

vi.mock("@/lib/supabase", () => ({ createAdminSupabaseClient: () => client() }));
vi.mock("@/lib/auth/request-user", () => ({ resolveRequestUser: async () => ({ user: { id: "user-1" }, supabase: client() }) }));
vi.mock("@/lib/feature-flags", () => ({ checkFeatureEnabled: async () => null, checkUserBanned: async () => null }));
vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: async () => null, bookingLimiter: {}, bearerVerifyLimiter: {}, getClientIp: () => "ip" }));
vi.mock("@/lib/salon-visibility", () => ({ isViewerAdmin: async () => false }));
vi.mock("@/lib/bookings/salon-booking-gate", () => ({
  checkSalonVisible: async () => null,
  checkSalonAcceptsBooking: () => ({ ok: false, status: 418, code: "PAST_STYLIST_CHECK", message: "past the stylist check" }),
}));

import { POST } from "@/app/api/bookings/route";

const post = (extra: Record<string, unknown>) =>
  POST(new NextRequest("http://localhost/api/bookings", {
    method: "POST",
    body: JSON.stringify({ slot_id: SLOT, service_id: SERVICE, ...extra }),
  }));

beforeEach(() => {
  state.slotStaff = OWN;
  state.staff = [
    { id: OWN, salon_id: SALON },
    { id: SAME_SALON_OTHER_STYLIST, salon_id: SALON },
    { id: OTHER_SALON_STYLIST, salon_id: "99999999-9999-4999-8999-999999999999" },
  ];
});

describe("POST /api/bookings stylist must match the chosen slot", () => {
  it("refuses a body stylist that is not the slot's stylist", async () => {
    const res = await post({ staff_member_id: OTHER_SALON_STYLIST });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("STAFF_SLOT_MISMATCH");
  });

  it("refuses another stylist of the same salon when the slot belongs to one stylist", async () => {
    const res = await post({ staff_member_id: SAME_SALON_OTHER_STYLIST });
    expect(res.status).toBe(400);
  });

  it("accepts the slot's own stylist", async () => {
    expect((await post({ staff_member_id: OWN })).status).toBe(418);
  });

  it("accepts no stylist in the body", async () => {
    expect((await post({})).status).toBe(418);
  });

  it("on a slot with no stylist, refuses a stylist of another salon", async () => {
    state.slotStaff = null;
    const res = await post({ staff_member_id: OTHER_SALON_STYLIST });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("STAFF_SLOT_MISMATCH");
  });

  it("never attaches a stylist to a slot outside the staff exclusion constraint", async () => {
    state.slotStaff = null;
    const res = await post({ staff_member_id: SAME_SALON_OTHER_STYLIST });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("STAFF_SLOT_MISMATCH");
    expect((await post({})).status).toBe(418);
  });
});
