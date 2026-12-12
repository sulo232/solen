import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// POST /api/bookings must run the REAL salon gates (lib/bookings/salon-booking-gate.ts, unit-tested
// on its own) on the slot's salon, and refuse before anything is written. Only the database is stubbed.
const SALON = "11111111-1111-4111-8111-111111111111";
const SLOT = "22222222-2222-4222-8222-222222222222";
const SERVICE = "33333333-3333-4333-8333-333333333333";

const state = vi.hoisted(() => ({
  salon: {} as Record<string, unknown>,
  writes: [] as string[],
}));

function client() {
  return {
    from(table: string) {
      const rows = () => {
        if (table === "availability_slots") {
          return [{ id: SLOT, salon_id: SALON, service_id: SERVICE, starts_at: "2030-01-10T10:00:00Z", ends_at: "2030-01-10T11:00:00Z",
            staff_member_id: null, status: "available", price_override: null,
            salons: { id: SALON, owner_id: "owner-1", name: "Salon", auto_assign_method: "manual", ...state.salon },
            services: { price: 50, name_de: "Schnitt" } }];
        }
        return [];
      };
      let wrote = false;
      const write = (op: string) => () => { wrote = true; state.writes.push(`${op} ${table}`); return q; };
      const q: any = {
        select: () => q, order: () => q, limit: () => q, in: () => q, eq: () => q, neq: () => q, is: () => q,
        gte: () => q, lte: () => q, lt: () => q, gt: () => q, not: () => q, or: () => q,
        insert: write("insert"), update: write("update"), upsert: write("upsert"), delete: write("delete"),
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        single: async () => ({ data: wrote ? { id: `${table}-new` } : rows()[0] ?? null, error: null }),
        then: (res: any, rej: any) => Promise.resolve({ data: rows(), error: null }).then(res, rej),
      };
      return q;
    },
    rpc: async () => { state.writes.push("rpc"); return { data: null, error: null }; },
  };
}

vi.mock("@/lib/supabase", () => ({ createAdminSupabaseClient: () => client() }));
vi.mock("@/lib/auth/request-user", () => ({ resolveRequestUser: async () => ({ user: { id: "user-1" }, supabase: client() }) }));
vi.mock("@/lib/feature-flags", () => ({ checkFeatureEnabled: async () => null, checkUserBanned: async () => null }));
vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: async () => null, bookingLimiter: {}, bearerVerifyLimiter: {}, getClientIp: () => "ip" }));
vi.mock("@/lib/pricing/booking-selection", () => ({ loadBookingSelection: async () => ({ totalMinutes: 60, primaryPrice: 50, extras: [] }) }));
vi.mock("@/lib/slots/booking-window", () => ({ loadBookingWindow: async () => () => true }));
vi.mock("@/lib/salon-visibility", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/salon-visibility")>()),
  isViewerAdmin: async () => false,
}));

import { POST } from "@/app/api/bookings/route";

const post = (extra: Record<string, unknown> = {}) =>
  POST(new NextRequest("http://localhost/api/bookings", {
    method: "POST",
    body: JSON.stringify({ slot_id: SLOT, service_id: SERVICE, payment_method: "in_person", ...extra }),
  }));

const open = { is_active: true, listed_on_marketplace: true, is_test: false, online_booking_enabled: true };

beforeEach(() => { state.salon = { ...open }; state.writes = []; });

describe("POST /api/bookings runs the salon gates before any write", () => {
  it.each([
    ["inactive salon", { is_active: false }, 404, "SALON_NOT_FOUND"],
    ["test salon", { is_test: true }, 404, "SALON_NOT_FOUND"],
    ["online booking off", { online_booking_enabled: false }, 403, "ONLINE_BOOKING_DISABLED"],
    ["on vacation that day", { vacation_start: "2030-01-08", vacation_end: "2030-01-12" }, 403, "SALON_ON_VACATION"],
    ["prepay salon, pay in person", { payment_mode: "prepay" }, 400, "ONLINE_PAYMENT_REQUIRED"],
  ])("%s: refused, nothing written", async (_label, patch, status, code) => {
    Object.assign(state.salon, patch);
    const res = await post();
    expect(res.status).toBe(status);
    const body = await res.json();
    // The hidden-salon refusal answers { error: "Salon not found" } (no code field), the rest { code }.
    if (code === "SALON_NOT_FOUND") expect(body.error).toBe("Salon not found");
    else expect(body.code).toBe(code);
    expect(state.writes).toEqual([]);
  });

  it("open salon: passes the gates (contrast case)", async () => {
    const res = await post();
    const body = await res.json().catch(() => ({}));
    expect(["SALON_NOT_FOUND", "ONLINE_BOOKING_DISABLED", "SALON_ON_VACATION", "ONLINE_PAYMENT_REQUIRED"]).not.toContain(body.code);
    expect(state.writes).toContain("insert bookings");
  });
});
