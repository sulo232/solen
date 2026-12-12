// Gate order and lazy admin lookup for lib/bookings/salon-booking-gate.ts (lifted out of POST /api/bookings).
import { describe, it, expect, vi } from "vitest";
import { checkSalonBookingGate, checkSalonVisible, checkSalonAcceptsBooking } from "@/lib/bookings/salon-booking-gate";

const live = { is_active: true, listed_on_marketplace: true, is_test: false };
const gate = (salon: Parameters<typeof checkSalonBookingGate>[0], over: { slotStartsAt?: string | null; paymentMethod?: string; allowed?: boolean; callerId?: string | null } = {}) => {
  const lookup = vi.fn(async () => over.allowed ?? false);
  return { lookup, run: () => checkSalonBookingGate(salon, { slotStartsAt: "slotStartsAt" in over ? over.slotStartsAt! : "2026-11-20T09:00:00Z", paymentMethod: over.paymentMethod ?? "in_person", caller: { id: over.callerId ?? "u1", isAdmin: lookup } }) };
};

describe("salon booking gate", () => {
  it("ok -> confirmed, and a visible salon never runs the owner/admin lookup", async () => {
    const g = gate(live);
    expect(await g.run()).toEqual({ ok: true, bookingStatus: "confirmed" });
    expect(g.lookup).not.toHaveBeenCalled();
  });
  it("manual_approval -> pending_approval; null salon fails open like the route did", async () => {
    expect(await gate({ ...live, booking_confirmation_mode: "manual_approval" }).run()).toEqual({ ok: true, bookingStatus: "pending_approval" });
    expect(await gate(null).run()).toEqual({ ok: true, bookingStatus: "confirmed" });
  });
  it.each([{ is_active: false }, { listed_on_marketplace: false }, { is_test: true }])("hidden %j -> 404 unless owner/admin", async (h) => {
    const denied = gate({ ...live, ...h });
    expect(await denied.run()).toEqual({ ok: false, code: "SALON_NOT_FOUND", status: 404, message: "Salon not found" });
    expect(denied.lookup).toHaveBeenCalledTimes(1);
    expect((await gate({ ...live, ...h }, { allowed: true }).run()).ok).toBe(true);
  });
  it("hidden salon: the owner passes without the admin lookup; a guest owner-id match never counts", async () => {
    const owner = gate({ ...live, is_active: false, owner_id: "o1" }, { callerId: "o1" });
    expect((await owner.run()).ok).toBe(true);
    expect(owner.lookup).not.toHaveBeenCalled();
    expect((await gate({ ...live, is_active: false }, { callerId: null }).run()).ok).toBe(false);
  });
  it("listed_on_marketplace null is visible (IS NOT FALSE)", async () => {
    expect((await gate({ ...live, listed_on_marketplace: null }).run()).ok).toBe(true);
  });
  it("online booking off -> 403; undefined/true fail open", async () => {
    expect(await gate({ ...live, online_booking_enabled: false }).run()).toMatchObject({ ok: false, code: "ONLINE_BOOKING_DISABLED", status: 403 });
    expect((await gate({ ...live, online_booking_enabled: true }).run()).ok).toBe(true);
  });
  it("vacation compares the UTC date of the slot, both bounds inclusive; no slot date skips it", async () => {
    const v = { ...live, vacation_start: "2026-11-20", vacation_end: "2026-11-22" };
    expect(await gate(v, { slotStartsAt: "2026-11-20T00:00:00Z" }).run()).toMatchObject({ code: "SALON_ON_VACATION", status: 403 });
    expect(await gate(v, { slotStartsAt: "2026-11-22T23:59:00Z" }).run()).toMatchObject({ code: "SALON_ON_VACATION" });
    expect((await gate(v, { slotStartsAt: "2026-11-23T00:00:00Z" }).run()).ok).toBe(true);
    expect((await gate(v, { slotStartsAt: null }).run()).ok).toBe(true);
  });
  it("deposit/prepay need online payment; enforced admin mode wins; at_salon passes", async () => {
    expect(await gate({ ...live, payment_mode: "prepay" }).run()).toMatchObject({ code: "ONLINE_PAYMENT_REQUIRED", status: 400 });
    expect((await gate({ ...live, payment_mode: "prepay" }, { paymentMethod: "online" }).run()).ok).toBe(true);
    expect(await gate({ ...live, payment_mode: "at_salon", payment_mode_admin: "deposit", payment_mode_enforced: true }).run()).toMatchObject({ code: "ONLINE_PAYMENT_REQUIRED" });
    expect((await gate({ ...live, payment_mode: "at_salon", payment_mode_admin: "deposit", payment_mode_enforced: false }).run()).ok).toBe(true);
  });
  it("order: hidden beats online-off beats vacation beats payment", async () => {
    const all = { ...live, is_active: false, online_booking_enabled: false, vacation_start: "2026-11-01", vacation_end: "2026-11-30", payment_mode: "prepay" };
    expect(await gate(all).run()).toMatchObject({ code: "SALON_NOT_FOUND" });
    expect(await gate({ ...all, is_active: true }).run()).toMatchObject({ code: "ONLINE_BOOKING_DISABLED" });
    expect(await gate({ ...all, is_active: true, online_booking_enabled: true }).run()).toMatchObject({ code: "SALON_ON_VACATION" });
  });
  it("the two stages used by POST /api/bookings agree with the combined call", async () => {
    expect(await checkSalonVisible({ ...live, is_test: true }, { id: null, isAdmin: async () => false })).toMatchObject({ code: "SALON_NOT_FOUND" });
    expect(checkSalonAcceptsBooking({ ...live, payment_mode: "deposit" }, { slotStartsAt: "2026-11-20T09:00:00Z", paymentMethod: "online" })).toEqual({ ok: true, bookingStatus: "confirmed" });
  });
});
