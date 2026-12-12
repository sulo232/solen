import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, createAdminSupabaseClient } from "@/lib/supabase";
import { resolveBookingActor } from "@/lib/bookings/authorize";
import { validateBody, bookingRescheduleSchema } from "@/lib/validations";
import { applyRateLimit, bookingLimiter, getClientIp } from "@/lib/ratelimit";
import { sendEmail, bookingReschedule, type EmailLocale } from "@/lib/email";
import { localizedField } from "@/lib/i18n/localized-field";
import { locales, defaultLocale } from "@/lib/locale-constants";
import { loadBookingWindow } from "@/lib/slots/booking-window";
import { zurichCalendarRange, zurichYmd } from "@/lib/time/zurich";
import type { Database } from "@/lib/database.types";

// Reschedule is allowed up to this many hours before the appointment (platform rule).
const RESCHEDULE_MIN_LEAD_HOURS = 24;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: bookingId } = await params;
  const body = await req.json().catch(() => null);
  const { data: validated, error: valError } = validateBody(bookingRescheduleSchema, body);
  if (valError) {
    return NextResponse.json(
      { error: "new_starts_at and new_ends_at required (ISO datetime)", message: valError.message, code: "VALIDATION_ERROR" },
      { status: 400 }
    );
  }
  const { new_starts_at, new_ends_at } = validated;

  // Centralized authorization (Task B). Replaces getSessionUser + the ad-hoc
  // `.eq("customer_id", user.id)` ownership filter (which referenced a column that does
  // not exist on `bookings` — only `user_id` does — so the old query always 404'd).
  // Reschedule is a customer action: only the booking's customer (or token guest) may do
  // it. The relational fetch for the slot's salon_id is kept below, entitlement proven.
  const { actor, booking, userId } = await resolveBookingActor(req, bookingId);
  if (!booking) {
    return NextResponse.json({ error: "Booking not found", code: "NOT_FOUND" }, { status: 404 });
  }
  if (actor !== "customer" && actor !== "guest") {
    return actor === null
      ? NextResponse.json({ error: "Booking not found", code: "NOT_FOUND" }, { status: 404 })
      : NextResponse.json({ error: "Forbidden", code: "FORBIDDEN" }, { status: 403 });
  }

  // userId is set for a logged-in customer, null for a token-verified guest
  // (resolveBookingActor's contract), so a guest reschedule falls back to IP.
  const rateLimited = await applyRateLimit(
    bookingLimiter,
    userId ? { userId } : { ip: getClientIp(req) }
  );
  if (rateLimited) return rateLimited;

  // Only an active booking can be rescheduled (audit gap: the previous version let a
  // cancelled/completed/no_show booking through, which could resurrect a dead booking's
  // slot claim).
  if (booking.status !== "confirmed" && booking.status !== "pending") {
    return NextResponse.json(
      { error: "Booking cannot be rescheduled", code: "INVALID_STATUS" },
      { status: 400 }
    );
  }

  // We still need a query client for the slot reads/writes below. resolveBookingActor
  // already proved entitlement, so this is no longer the ownership gate.
  const { supabase } = await getSessionUser();
  // availability_slots UPDATE is owner-only under RLS, so a customer's session client
  // silently no-ops every slot write. Slot state changes are a SYSTEM op: route them through
  // the service-role client. Booking-row writes stay on `supabase` (bookings_update_own
  // permits the owner). Council 2026-07-07.
  const admin = createAdminSupabaseClient();

  // Check if reschedule window has passed (platform lead-time rule).
  const bookingDate = new Date(booking.starts_at);
  const now = new Date();
  const hoursUntilBooking = (bookingDate.getTime() - now.getTime()) / (1000 * 60 * 60);

  if (hoursUntilBooking < RESCHEDULE_MIN_LEAD_HOURS) {
    return NextResponse.json(
      { error: "Cannot reschedule within 24 hours of booking", code: "RESCHEDULE_WINDOW_PASSED" },
      { status: 403 }
    );
  }

  // booking.salon_id is on the row directly (resolveBookingActor selects *), so the old
  // availability_slots!inner join is no longer needed to derive the salon.
  const salonId = booking.salon_id;

  // The booked interval, not today's service catalog, is the immutable duration.
  const oldStart = Date.parse(booking.starts_at);
  const oldEnd = Date.parse(booking.ends_at);
  const newStart = Date.parse(new_starts_at);
  const newEnd = Date.parse(new_ends_at);
  const durationMs = oldEnd - oldStart;
  if (!Number.isFinite(oldStart) || !Number.isFinite(oldEnd) || !Number.isFinite(newStart) || !Number.isFinite(newEnd) || durationMs <= 0 || newStart <= Date.now() || newEnd - newStart !== durationMs) {
    return NextResponse.json({ error: "Invalid appointment interval", code: "INVALID_INTERVAL" }, { status: 400 });
  }
  if (!salonId || !booking.service_id || !booking.staff_member_id || !booking.slot_id) {
    return NextResponse.json({ error: "Booking cannot be rescheduled", code: "INVALID_BOOKING" }, { status: 400 });
  }
  let extras: unknown;
  try {
    extras = typeof booking.extras_addons === "string" ? JSON.parse(booking.extras_addons) : booking.extras_addons ?? [];
  } catch {
    return NextResponse.json({ error: "Booking services unavailable", code: "INVALID_BOOKING" }, { status: 400 });
  }
  if (!Array.isArray(extras) || extras.some((extra) => !extra || typeof extra.id !== "string" || !extra.id)) {
    return NextResponse.json({ error: "Booking services unavailable", code: "INVALID_BOOKING" }, { status: 400 });
  }
  // A primary option adjustment uses the primary service ID as its extra row.
  const serviceIds = [...new Set<string>([booking.service_id, ...extras.map((extra) => extra.id)])];

  // Find an available new slot (fail-fast; the CAS claim below is the real guard). Filtered by
  // the booking's own service_id/staff_member_id (audit finding #18: an unfiltered query could
  // match a slot for a DIFFERENT service/staff at the salon) and .limit(1).maybeSingle() instead
  // of .single() (busy salons routinely have >1 matching slot in the window, which made .single()
  // error and spuriously 409 the reschedule).
  const newSlotQuery = supabase
    .from("availability_slots")
    .select("id, salon_id, service_id, staff_member_id, starts_at, ends_at, price_override, status")
    .eq("salon_id", salonId)
    .eq("service_id", booking.service_id)
    .eq("staff_member_id", booking.staff_member_id)
    .eq("status", "available")
    .eq("starts_at", new_starts_at);
  const { data: newSlot, error: slotError } = await newSlotQuery.limit(1).maybeSingle();

  if (slotError) {
    console.error("[Reschedule] Slot lookup failed:", slotError);
    return NextResponse.json({ error: "Availability lookup failed", code: "DB_ERROR" }, { status: 503 });
  }
  if (!newSlot || newSlot.salon_id !== salonId || newSlot.service_id !== booking.service_id || newSlot.staff_member_id !== booking.staff_member_id || newSlot.status !== "available" || Date.parse(newSlot.starts_at) !== newStart || !Number.isFinite(Date.parse(newSlot.ends_at)) || newSlot.price_override === undefined) {
    return NextResponse.json(
      { error: "New time slot is not available", code: "SLOT_TAKEN" },
      { status: 409 }
    );
  }

  try {
    const range = zurichCalendarRange(zurichYmd(new Date(newStart)), zurichYmd(new Date(newStart)));
    if (!range) throw new Error("Invalid appointment day");
    const fits = await loadBookingWindow(admin, { salonId, serviceIds, staffId: booking.staff_member_id, from: range.start, to: range.end });
    if (!fits(booking.staff_member_id, newSlot.starts_at, durationMs / 60_000)) {
      return NextResponse.json({ error: "New time slot is not available", code: "SLOT_TAKEN" }, { status: 409 });
    }
  } catch (error) {
    console.error("[Reschedule] Availability lookup failed:", error);
    return NextResponse.json({ error: "Availability lookup failed", code: "DB_ERROR" }, { status: 503 });
  }

  // The service-role RPC locks and moves both slots and the booking atomically.
  let movedId: unknown;
  let moveError: { code?: string } | null;
  try {
    const result = await admin.rpc("reschedule_booking", {
      p_booking_id: bookingId, p_user_id: booking.user_id ?? null,
      p_updated_at: booking.updated_at ?? null, p_old_slot_id: booking.slot_id,
      p_new_slot_id: newSlot.id, p_starts_at: new_starts_at, p_ends_at: new_ends_at,
      p_offered_end: newSlot.ends_at, p_price_override: newSlot.price_override,
    });
    movedId = result.data;
    moveError = result.error;
  } catch (error) {
    console.error("[Reschedule] Atomic move request failed:", error);
    return NextResponse.json({ error: "Reschedule unavailable", code: "DB_ERROR" }, { status: 503 });
  }
  if (moveError) {
    console.error("[Reschedule] Atomic move failed:", moveError);
    if (moveError.code === "P0002" || moveError.code === "23P01") {
      return NextResponse.json({ error: "Slot no longer available", code: "SLOT_TAKEN" }, { status: 409 });
    }
    return NextResponse.json({ error: "Reschedule unavailable", code: "DB_ERROR" }, { status: 503 });
  }
  if (movedId !== bookingId) {
    console.error("[Reschedule] Atomic move returned an unexpected booking ID");
    return NextResponse.json({ error: "Reschedule unavailable", code: "DB_ERROR" }, { status: 503 });
  }

  // Notify only after the RPC confirms the committed move.
  // Classification: booking lifecycle notice (same class as the confirmation and cancellation
  // emails), so it honors the opt-out profiles.notification_email ("Confirmations, reminders,
  // cancellations"), exactly as app/api/bookings/route.ts and lib/notifications.ts do. A guest
  // (no user_id) has no profile or toggle, so guest_email always gets it, same as the guest
  // confirmation; bookings has no locale column, so a guest falls back to German.
  // Failures are logged and never change the response: the reschedule already committed.
  await sendRescheduleEmail(admin, booking as RescheduleEmailBooking, new_starts_at);

  // Success - return updated booking
  return NextResponse.json({
    success: true,
    booking: { id: bookingId, slot_id: newSlot.id, starts_at: new_starts_at, ends_at: new_ends_at },
  });
}

// resolveBookingActor returns the full row untyped (BookingRow = Record<string, any>); these
// are the columns read here, all present on bookings per _inventory/_db-columns.json.
type RescheduleEmailBooking = Pick<
  Database["public"]["Tables"]["bookings"]["Row"],
  "id" | "user_id" | "guest_email" | "salon_id" | "service_id" | "starts_at"
>;

async function sendRescheduleEmail(
  admin: ReturnType<typeof createAdminSupabaseClient>,
  booking: RescheduleEmailBooking,
  newStartsAt: string
): Promise<void> {
  try {
    let recipientEmail: string | null = null;
    let locale: EmailLocale = defaultLocale;
    if (booking.user_id) {
      const { data: profile, error: preferenceError } = await admin
        .from("profiles")
        .select("locale, notification_email")
        .eq("id", booking.user_id)
        .maybeSingle();
      if (preferenceError || !profile) {
        // Fail closed: an unreadable preference is never treated as consent.
        console.error("[Reschedule] notification preference lookup failed, email skipped", { bookingId: booking.id, preferenceError });
        return;
      }
      if (profile.notification_email === false) return;
      locale = (locales as readonly string[]).includes(profile.locale ?? "") ? (profile.locale as EmailLocale) : defaultLocale;
      const { data: authUser } = await admin.auth.admin.getUserById(booking.user_id);
      recipientEmail = authUser?.user?.email ?? null;
    } else {
      recipientEmail = booking.guest_email;
    }
    if (!recipientEmail) return;

    const [{ data: service }, { data: salon }] = await Promise.all([
      admin.from("services").select("name_de, name_en, name_fr, name_it").eq("id", booking.service_id).maybeSingle(),
      admin.from("salons").select("name").eq("id", booking.salon_id).maybeSingle(),
    ]);
    await sendEmail(
      bookingReschedule(
        recipientEmail,
        {
          service: localizedField(service, "name", locale) || "Service",
          salon: salon?.name ?? "Salon",
          oldDate: booking.starts_at,
          newDate: newStartsAt,
        },
        locale
      )
    );
  } catch (err) {
    console.error("[Reschedule] customer reschedule email failed", { bookingId: booking.id, err });
  }
}
