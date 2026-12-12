"use client";

import * as React from "react";
import { useTranslations, useLocale } from "next-intl";
import { Info } from "lucide-react";
import { getLocalTimeZone, today } from "@internationalized/date";
import { Sheet, SheetHeader, SheetBody, SheetCTARow } from "@/app/[locale]/_components/primitives/Sheet";
import { DateTimePicker, type DateTimeValue } from "@/app/[locale]/_components/primitives/DateTimePicker";
import Spinner from "@/components-legacy/ui/Spinner";
import { formatCurrency } from "@/lib/format-currency";
import type { Booking } from "./BookingCard";
import { isAvailableSelection, pickerSlots, readAvailability } from "./DateTimeStep";
import { zurichHhmm } from "@/lib/time/zurich";

// Platform rule mirrored from app/api/bookings/[id]/reschedule/route.ts (RESCHEDULE_MIN_LEAD_HOURS).
const RESCHEDULE_MIN_LEAD_HOURS = 24;

export function rescheduleSelection(booking: Booking) {
  if (!booking.salon_id || !booking.service_id || !booking.staff_member_id ||
      booking.bundle_id === undefined || booking.extras_addons === undefined) return null;
  const duration = (Date.parse(booking.ends_at) - Date.parse(booking.starts_at)) / 60000;
  if (!Number.isSafeInteger(duration) || duration <= 0) return null;
  let extras: unknown;
  try { extras = booking.extras_addons === null ? [] : JSON.parse(booking.extras_addons); }
  catch { return null; }
  if (!Array.isArray(extras)) return null;
  const serviceIds = [booking.service_id];
  const optionIds: string[] = [];
  for (const entry of extras) {
    if (!entry || typeof entry.id !== "string" || !entry.id ||
        (entry.option_id != null && (typeof entry.option_id !== "string" || !entry.option_id))) return null;
    if (!serviceIds.includes(entry.id)) serviceIds.push(entry.id);
    if (entry.option_id) optionIds.push(entry.option_id);
  }
  if (new Set(optionIds).size !== optionIds.length) return null;
  return { salon_id: booking.salon_id, staff_id: booking.staff_member_id, service_ids: serviceIds.join(","),
    ...(optionIds.length ? { option_ids: optionIds.join(",") } : {}),
    ...(booking.bundle_id ? { bundle_id: booking.bundle_id } : {}), duration_minutes: String(duration) };
}

/**
 * RescheduleSheet. The missing customer-facing UI for POST /api/bookings/[id]/reschedule
 * (backend already existed: zod bookingRescheduleSchema, resolveBookingActor authz, claimSlot,
 * rate-limited, RESCHEDULE_MIN_LEAD_HOURS=24). Built to the mockup at commit b3d99fc67
 * (public/_mockups/confirmation-v2.html, right frame "Move your appointment") , that file lives on
 * branch claude/backend-analysis-improvements-77f02b, NOT on main, so do not expect it in this tree.
 * Owner instruction was "make it and make a fucking slot picker"; treat the mockup as the visual
 * target, not as a recorded sign-off. Reuses the
 * existing DateTimePicker primitive (strip layout) instead of a bespoke date control
 * (V3-D445), and the same availability endpoints DateTimeStep.tsx already calls. Mirrors
 * CancelBookingSheet's sheet shape (Sheet primitive, inline loading/error, guarded close
 * while a request is in flight).
 * mockup-ok: treatment matches the confirmation-v2.html right frame at b3d99fc67 (lead box border-only,
 * no sunken fill; blue accent selection is the locked booking-picker exception).
 */
export default function RescheduleSheet({
  booking,
  isOpen,
  onOpenChange,
  onRescheduled,
}: {
  booking: Booking | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onRescheduled: () => void;
}) {
  const t = useTranslations("bookingsList");
  const tDate = useTranslations("booking.dateSelection");
  const tTime = useTranslations("booking.timeSelection");
  const locale = useLocale();

  const [value, setValue] = React.useState<DateTimeValue>({ date: null, time: null });
  const [unavailableDates, setUnavailableDates] = React.useState<Set<string>>(new Set());
  const [availability, setAvailability] = React.useState<Awaited<ReturnType<typeof readAvailability>>>(null);
  const [isLoadingSlots, setIsLoadingSlots] = React.useState(false);
  const [slotsError, setSlotsError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [now, setNow] = React.useState(Date.now);

  React.useEffect(() => {
    if (!isOpen) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [isOpen]);

  // Reset local picker state each time the sheet opens (possibly for a different booking).
  React.useEffect(() => {
    if (!isOpen) return;
    setValue({ date: null, time: null });
    setAvailability(null);
    setUnavailableDates(new Set());
    setSlotsError(null);
    setError(null);
  }, [isOpen, booking?.id]);

  const hoursUntilBooking = booking
    ? (new Date(booking.starts_at).getTime() - now) / (1000 * 60 * 60)
    : 0;
  const windowPassed = hoursUntilBooking < RESCHEDULE_MIN_LEAD_HOURS;

  const selection = booking ? rescheduleSelection(booking) : null;
  const selectionKey = selection ? JSON.stringify([booking?.id, selection]) : "";
  const date = value.date?.toString() ?? null;
  const key = JSON.stringify([selectionKey, date]);
  const currentAvailability = availability?.key === key ? availability : null;
  const selectedSlot = currentAvailability?.slots.find((slot) => slot.startsAt === value.time);
  const valid = isAvailableSelection(currentAvailability, key, date, selectedSlot?.time ?? null, value.time, now);

  // Fetch unavailable dates for this booking's salon/staff/service (mirrors DateTimeStep.tsx:80).
  React.useEffect(() => {
    if (!isOpen || !selection || windowPassed) return;
    const controller = new AbortController();
    (async () => {
      try {
        const params = new URLSearchParams(selection);
        const res = await fetch(`/api/availability/unavailable-dates?${params}`, { signal: controller.signal });
        if (!res.ok) throw new Error("Failed to fetch unavailable dates");
        const data = await res.json();
        if (!Array.isArray(data.unavailableDates)) throw new Error("Invalid unavailable dates");
        if (!controller.signal.aborted) setUnavailableDates(new Set(data.unavailableDates));
      } catch (err) {
        if (!controller.signal.aborted) {
          console.error("[RescheduleSheet] Failed to fetch unavailable dates:", err);
          setSlotsError(tTime("errorFetchingSlots"));
        }
      }
    })();
    return () => {
      controller.abort();
    };
  }, [isOpen, selectionKey, windowPassed, tTime]);

  // Fetch time slots when a date is picked (mirrors DateTimeStep.tsx:106).
  React.useEffect(() => {
    if (!isOpen || !selection || !date || windowPassed) return;
    const controller = new AbortController();
    setIsLoadingSlots(true);
    setSlotsError(null);
    setAvailability(null);
    (async () => {
      try {
        const result = await readAvailability(key, selection, date, Number(selection.duration_minutes), controller.signal);
        if (!controller.signal.aborted) setAvailability(result);
      } catch (err) {
        if (!controller.signal.aborted) {
          console.error("[RescheduleSheet] Failed to fetch time slots:", err);
          setSlotsError(tTime("errorFetchingSlots"));
          setAvailability(null);
        }
      } finally {
        if (!controller.signal.aborted) setIsLoadingSlots(false);
      }
    })();
    return () => {
      controller.abort();
    };
  }, [isOpen, selectionKey, date, key, windowPassed, tTime]);

  if (!booking) return null;

  const localeCode = locale === "de" ? "de-CH" : locale === "fr" ? "fr-CH" : locale === "it" ? "it-CH" : "en-CH";
  const paidChf = booking.price_paid;

  const targetLabel =
    value.date && value.time
      ? new Intl.DateTimeFormat(localeCode, { weekday: "short", day: "numeric", month: "short" }).format(
          value.date.toDate(getLocalTimeZone())
        )
      : null;

  const confirmReschedule = async () => {
    if (submitting || isLoadingSlots || !value.date || !value.time || !selection ||
        Date.parse(booking.starts_at) - Date.now() < RESCHEDULE_MIN_LEAD_HOURS * 3600000 ||
        !isAvailableSelection(currentAvailability, key, date, selectedSlot?.time ?? null, value.time)) return;
    setSubmitting(true);
    setError(null);
    try {
      const newStartsAt = value.time;
      const newEndsAt = new Date(Date.parse(newStartsAt) + Number(selection.duration_minutes) * 60_000).toISOString();
      const response = await fetch(`/api/bookings/${booking.id}/reschedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ new_starts_at: newStartsAt, new_ends_at: newEndsAt }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || data.error || `Reschedule failed: ${response.statusText}`);
      }
      onRescheduled();
    } catch (err) {
      console.error("[RescheduleSheet] Failed to reschedule booking:", err);
      setError(err instanceof Error ? err.message : t("rescheduleError"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (submitting) return; // guard close while the request is in flight, mirrors CancelBookingSheet's cancelling guard
        onOpenChange(open);
      }}
      height="auto"
      aria-label={t("rescheduleTitle")}
    >
      <SheetHeader title={t("rescheduleTitle")} onClose={() => onOpenChange(false)} closeAriaLabel={t("rescheduleCloseAria")} />
      <SheetBody>
        {windowPassed ? (
          // No point repeating the 24h policy line here, the message below already states it
          // specifically for this booking (copy economy: don't say the same fact twice).
          <p className="rounded-card bg-s-bg-sunken px-[18px] py-4 text-[14px] font-[400] leading-5 text-s-ink-2">
            {t("rescheduleWindowPassed")}
          </p>
        ) : (
          <div className="flex gap-2 rounded-[12px] border border-s-border px-3 py-2.5 text-[14px] font-[400] leading-5 text-s-ink-2">
            <Info size={14} strokeWidth={1.6} className="mt-0.5 shrink-0" aria-hidden />
            <span>{paidChf > 0 ? t("rescheduleLeadPaid", { amount: formatCurrency(paidChf, locale) }) : t("rescheduleLead")}</span>
          </div>
        )}

        {!windowPassed && selection && (
          <div className="mt-5">
            <DateTimePicker
              value={value}
              onChange={setValue}
              dateLayout="strip"
              selectedTone="accent"
              slots={pickerSlots(currentAvailability?.slots ?? [])}
              isLoadingSlots={isLoadingSlots}
              minDate={today("Europe/Zurich")}
              isDateDisabled={(d) => unavailableDates.has(d.toString())}
              dateLabel={tDate("pickDate")}
              timeLabel={tTime("title")}
              labels={{
                morning: tTime("morning"),
                afternoon: tTime("afternoon"),
                evening: tTime("evening"),
                availableTimes: tTime("title"),
                moreDates: tDate("pickDate"),
              }}
              emptySlotContent={
                slotsError ? (
                  <p className="py-4 text-center text-[14px] font-[400] leading-5 text-s-ink-2">{slotsError}</p>
                ) : (
                  <p className="py-4 text-center text-[14px] font-[400] leading-5 text-s-ink-2">{tTime("noSlotsAvailable")}</p>
                )
              }
            />
          </div>
        )}

        {!windowPassed && !selection && <p className="mt-4 text-[14px] font-[400] leading-5 text-s-error">{tTime("errorFetchingSlots")}</p>}

        {error && <p className="mt-4 text-[14px] font-[400] leading-5 text-s-error">{error}</p>}
      </SheetBody>
      <SheetCTARow layout="primary-only">
        <button
          type="button"
          onClick={confirmReschedule}
          disabled={windowPassed || !valid || isLoadingSlots || submitting}
          className="flex h-[52px] w-full items-center justify-center gap-2 rounded-btn bg-s-ink text-[15px] font-[600] text-white transition active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {submitting && <Spinner size="sm" invert />}
          {windowPassed
            ? t("rescheduleWindowPassedCta")
            : targetLabel && value.time
              ? t("rescheduleCta", { date: targetLabel, time: zurichHhmm(new Date(value.time)) })
              : t("reschedulePickPrompt")}
        </button>
      </SheetCTARow>
    </Sheet>
  );
}
