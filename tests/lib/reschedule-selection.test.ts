import { afterEach, describe, expect, it, vi } from "vitest";
import { rescheduleSelection } from "@/components-legacy/booking/RescheduleSheet";
import { readAvailability, isAvailableSelection } from "@/components-legacy/booking/DateTimeStep";
import type { Booking } from "@/components-legacy/booking/BookingCard";

const booking: Booking = {
  id: "booking", user_id: "user", salon_id: "salon", service_id: "primary", slot_id: "slot",
  staff_member_id: "staff", bundle_id: "bundle", extras_addons: JSON.stringify([
    { id: "primary", option_id: "option", price: 10 }, { id: "extra", price: 20 },
  ]), starts_at: "2026-10-25T00:30:00.000Z", ends_at: "2026-10-25T01:45:00.000Z",
  price_paid: 50, status: "confirmed", service: { id: "primary", name_de: "A", name_en: "A", duration_minutes: 30, price: 30 },
};
afterEach(() => vi.unstubAllGlobals());

describe("reschedule selection", () => {
  it("uses the booked interval and all original identities for both reads", async () => {
    const selection = rescheduleSelection(booking)!;
    expect(selection).toEqual({ salon_id: "salon", staff_id: "staff", service_ids: "primary,extra", option_ids: "option", bundle_id: "bundle", duration_minutes: "75" });
    const fetchMock = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ slots: [{ time: "02:30", startsAt: "2026-10-25T00:30:00.000Z", isAvailable: true }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ unavailableDates: [] }) });
    vi.stubGlobal("fetch", fetchMock);
    const result = await readAvailability("current", selection, "2026-10-25", 75, new AbortController().signal);
    for (const [url] of fetchMock.mock.calls) {
      const params = new URL(String(url), "http://localhost").searchParams;
      for (const [key, value] of Object.entries(selection)) expect(params.get(key)).toBe(value);
    }
    expect(isAvailableSelection(result, "current", "2026-10-25", "02:30", "2026-10-25T00:30:00.000Z", 0)).toBe(true);
    expect(isAvailableSelection(result, "current", "2026-10-25", "02:30", "2026-10-25T01:30:00.000Z", 0)).toBe(false);
    expect(isAvailableSelection(result, "old", "2026-10-25", "02:30", "2026-10-25T00:30:00.000Z", 0)).toBe(false);
  });
  it("does not guess missing or invalid selection data", () => {
    expect(rescheduleSelection({ ...booking, extras_addons: undefined })).toBeNull();
    expect(rescheduleSelection({ ...booking, staff_member_id: undefined })).toBeNull();
    expect(rescheduleSelection({ ...booking, extras_addons: "bad" })).toBeNull();
    expect(rescheduleSelection({ ...booking, ends_at: booking.starts_at })).toBeNull();
    expect(rescheduleSelection({ ...booking, staff_member_id: null })).toBeNull();
    expect(rescheduleSelection({ ...booking, extras_addons: null, bundle_id: null })).toMatchObject({ service_ids: "primary", staff_id: "staff" });
  });
});
