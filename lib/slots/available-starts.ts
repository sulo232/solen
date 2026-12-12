import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { loadBookingSelection } from "@/lib/pricing/booking-selection";
import { loadPricedBundle } from "@/lib/pricing/bundle";
import { loadBookingWindow, readPages } from "@/lib/slots/booking-window";
import { isSalonHidden } from "@/lib/salon-visibility";
import { zurichCalendarRange, zurichYmd } from "@/lib/time/zurich";

const uuid = z.string().uuid();
const filters = z.object({
  salonId: uuid,
  staffId: uuid.nullable(),
  serviceIds: z.array(uuid).min(1).max(11),
  optionIds: z.array(uuid).max(11),
  bundleId: uuid.nullable(),
});

/** Both calendar views use the same primary start and the same full reservation window. */
export async function availableStarts(admin: SupabaseClient, query: URLSearchParams, day?: string) {
  const parsed = filters.safeParse({
    salonId: query.get("salon_id"), staffId: query.get("staff_id") || null,
    serviceIds: query.get("service_ids")?.split(","),
    optionIds: query.get("option_ids")?.split(",").filter(Boolean) ?? [],
    bundleId: query.get("bundle_id") || null,
  });
  if (!parsed.success) return null;
  const { salonId, staffId, serviceIds, optionIds, bundleId } = parsed.data;
  const first = day ?? zurichYmd(new Date());
  const firstRange = zurichCalendarRange(first, first);
  if (!firstRange) return null;
  const anchor = Date.parse(first + "T00:00:00Z");
  const dates = Array.from({ length: day ? 1 : 60 }, (_, i) =>
    new Date(anchor + i * 86400000).toISOString().slice(0, 10));
  const last = dates[dates.length - 1];
  const lastRange = zurichCalendarRange(last, last);
  if (!lastRange) return null;
  const from = firstRange.start, to = lastRange.end;
  const { data: salon, error } = await admin.from("salons")
    .select("is_active, listed_on_marketplace, is_test, online_booking_enabled, vacation_start, vacation_end")
    .eq("id", salonId).maybeSingle();
  if (error) throw error;
  const empty = { starts: [] as string[], dates, from, to, salonId };
  if (!salon || isSalonHidden(salon) || salon.online_booking_enabled === false) return empty;
  const selection = await loadBookingSelection(admin, { salonId, serviceIds, optionIds, bundle: !!bundleId });
  if (!selection) return null;
  if (bundleId) {
    const result = await loadPricedBundle(admin, { salonId, bundleId, selectedServiceIds: serviceIds });
    if (!result.ok && result.code === "BUNDLE_READ_FAILED") throw new Error("Bundle lookup failed");
    if (!result.ok || result.bundle.totalMinutes !== selection.totalMinutes) return null;
  }
  const duration = query.get("duration_minutes") ?? (day ? "30" : null);
  if (duration !== null && (!/^\d+$/.test(duration) || !Number.isSafeInteger(Number(duration)) || Number(duration) < 1)) return null;
  // The supplied duration may narrow a lookup but never shorten the server's reservation.
  const minutes = Math.max(selection.totalMinutes, Number(duration));
  const multi = serviceIds.length > 1 || optionIds.length > 0;
  const [fits, slots] = await Promise.all([
    loadBookingWindow(admin, { salonId, serviceIds, staffId, from, to }),
    readPages(() => {
      let q = admin.from("availability_slots").select("id, staff_member_id, starts_at, ends_at, price_override")
        .eq("salon_id", salonId).eq("status", "available").eq("service_id", serviceIds[0])
        .gte("starts_at", from).lt("starts_at", to);
      if (staffId) q = q.eq("staff_member_id", staffId);
      return q;
    }, ["starts_at", "id"]),
  ]);
  const now = Date.now();
  const starts: string[] = [];
  for (const slot of slots) {
    const start = Date.parse(slot.starts_at);
    if (!Number.isFinite(start) || start <= now || start < Date.parse(from) || start >= Date.parse(to)) continue;
    if (slot.price_override != null && Number(slot.price_override) !== selection.primaryPrice) continue;
    if (!multi && Date.parse(slot.ends_at) - start < minutes * 60000) continue;
    if (slot.staff_member_id) {
      if (!fits(slot.staff_member_id, slot.starts_at, minutes)) continue;
    } else {
      // An unassigned, manually offered single slot cannot authorize a widened appointment.
      const date = zurichYmd(new Date(start));
      if (multi || staffId || (salon.vacation_start && salon.vacation_end && date >= salon.vacation_start && date <= salon.vacation_end)) continue;
    }
    starts.push(slot.starts_at);
  }
  return { ...empty, starts };
}
