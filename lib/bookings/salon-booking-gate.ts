// lib/bookings/salon-booking-gate.ts
//
// The salon-side gates every way of creating a booking must pass, in one place. Lifted unchanged
// out of POST /api/bookings (exists-check: `npm run exists booking gate salon bookable`, 0 hits;
// the only existing pieces are isSalonHidden/isViewerAdmin (lib/salon-visibility.ts, moved out of lib/salon-detail.ts) and
// effectivePaymentMode in ./payment-mode.ts, which this file reuses). Callers: POST /api/bookings,
// POST /api/bookings/recurring (first occurrence), lib/bookings/recurring-generate.ts (cron).
//
// Order is part of the contract: hidden salon (404) -> online booking off (403) -> vacation (403)
// -> deposit/prepay without online payment (400). POST /api/bookings runs the two stages
// separately because its staff auto-assign step sits between them; everyone else calls
// checkSalonBookingGate. Pure apart from the lazy admin lookup in `caller.isAdmin`.
import { effectivePaymentMode } from "@/lib/bookings/payment-mode";
import { isSalonHidden } from "@/lib/salon-visibility";

/** The salons columns the gates read; select exactly these where a caller loads the salon itself. */
export const SALON_GATE_COLUMNS =
  "owner_id, is_active, listed_on_marketplace, is_test, online_booking_enabled, vacation_start, vacation_end, payment_mode, payment_mode_admin, payment_mode_enforced, booking_confirmation_mode";

export interface SalonGateFields {
  owner_id?: string | null;
  is_active?: boolean | null;
  listed_on_marketplace?: boolean | null;
  is_test?: boolean | null;
  online_booking_enabled?: boolean | null;
  vacation_start?: string | null;
  vacation_end?: string | null;
  payment_mode?: string | null;
  payment_mode_admin?: string | null;
  payment_mode_enforced?: boolean | null;
  booking_confirmation_mode?: string | null;
}

export type GateRefusalCode =
  | "SALON_NOT_FOUND"
  | "ONLINE_BOOKING_DISABLED"
  | "SALON_ON_VACATION"
  | "ONLINE_PAYMENT_REQUIRED";

export interface GateRefusal {
  code: GateRefusalCode;
  /** HTTP status the refusal maps to. */
  status: number;
  message: string;
}

export type SalonGateResult =
  | { ok: true; bookingStatus: "confirmed" | "pending_approval" }
  | ({ ok: false } & GateRefusal);

/** The caller as the visibility gate needs them: their user id (none for a guest) and a lazy admin lookup. */
export interface GateCaller {
  id?: string | null;
  isAdmin: () => Promise<boolean>;
}

/** Stage 1: a hidden salon is a 404 for everyone but its owner and admins. The admin lookup runs
 *  only when the salon is hidden and the caller is not the owner. */
export async function checkSalonVisible(
  salon: SalonGateFields | null | undefined,
  caller: GateCaller,
): Promise<GateRefusal | null> {
  if (!salon || !isSalonHidden(salon)) return null;
  if (caller.id != null && caller.id === salon.owner_id) return null;
  if (await caller.isAdmin()) return null;
  return { code: "SALON_NOT_FOUND", status: 404, message: "Salon not found" };
}

/** Stage 2: the salon's own booking rules, plus the status a new booking starts in.
 *  `slotStartsAt` null = no slot to date-check, so the vacation gate is skipped. The vacation gate
 *  compares the UTC date of the slot start (day-granular), exactly as POST /api/bookings always has. */
export function checkSalonAcceptsBooking(
  salon: SalonGateFields | null | undefined,
  ctx: { slotStartsAt: string | null; paymentMethod?: string | null },
): SalonGateResult {
  // `=== false` only: a missing/true flag fails open (default is true, existing salons backfilled).
  if (salon?.online_booking_enabled === false) {
    return { ok: false, code: "ONLINE_BOOKING_DISABLED", status: 403, message: "This salon is not accepting online bookings." };
  }
  if (salon?.vacation_start && salon?.vacation_end && ctx.slotStartsAt) {
    const bookingDate = String(ctx.slotStartsAt).slice(0, 10); // YYYY-MM-DD (UTC; day-granular guard)
    if (bookingDate >= salon.vacation_start && bookingDate <= salon.vacation_end) {
      return { ok: false, code: "SALON_ON_VACATION", status: 403, message: "This salon is on vacation for the selected date." };
    }
  }
  // An admin override that is actually enforced is the authority, via effectivePaymentMode.
  const mode = effectivePaymentMode({
    payment_mode: salon?.payment_mode ?? null,
    payment_mode_admin: salon?.payment_mode_admin ?? null,
    payment_mode_enforced: salon?.payment_mode_enforced ?? null,
  });
  if ((mode === "deposit" || mode === "prepay") && ctx.paymentMethod !== "online") {
    return { ok: false, code: "ONLINE_PAYMENT_REQUIRED", status: 400, message: "This salon requires online payment." };
  }
  return { ok: true, bookingStatus: salon?.booking_confirmation_mode === "manual_approval" ? "pending_approval" : "confirmed" };
}

/** Both stages in order, for callers with no step in between. */
export async function checkSalonBookingGate(
  salon: SalonGateFields | null | undefined,
  ctx: { slotStartsAt: string | null; paymentMethod?: string | null; caller: GateCaller },
): Promise<SalonGateResult> {
  const hidden = await checkSalonVisible(salon, ctx.caller);
  if (hidden) return { ok: false, ...hidden };
  return checkSalonAcceptsBooking(salon, ctx);
}
