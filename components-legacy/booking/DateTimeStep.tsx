'use client';

import { useState, useEffect } from 'react';
import { useTranslations } from 'next-intl';
import Image from 'next/image';
import { motion } from 'motion/react';
import { Clock, ChevronDown, Users } from 'lucide-react';
import { useBooking } from '@/lib/booking-context';
import { parseDate, today, type CalendarDate } from '@internationalized/date';
import { zurichHhmm, zurichYmd } from '@/lib/time/zurich';
import { DateTimePicker, useEnterMotion } from '@/app/[locale]/_components/primitives';
import Spinner from '@/components-legacy/ui/Spinner';
import type { StaffMember } from '@/lib/types';

interface DateTimeStepProps {
  salonId: string;
  staffList: StaffMember[];
  isLoggedIn: boolean;
  salonName: string;
  /** Where "Weiter" advances. The wizard passes 'hair' when the cart has hair services
   *  (owner mockup booking-hair-step); defaults to the legacy 'confirm' (= pay-confirm). */
  nextStep?: import('@/lib/booking-state').BookingStep;
}

interface TimeSlot {
  time: string;
  startsAt: string;
  isAvailable: boolean;
}

type Availability = { key: string; slots: { time: string; startsAt: string; available: boolean }[]; unavailableDates: Set<string> };

export function isAvailableSelection(availability: Availability | null, key: string, date: string | null, time: string | null, startsAt: string | null | undefined, now = Date.now()): boolean {
  if (!availability || availability.key !== key || !date || !time || !startsAt || availability.unavailableDates.has(date)) return false;
  if (!/^\d{2}:\d{2}$/.test(time) || !availability.slots.some((slot) => slot.time === time && slot.startsAt === startsAt && slot.available)) return false;
  const instant = new Date(startsAt);
  return Number.isFinite(instant.getTime()) && zurichYmd(instant) === date && zurichHhmm(instant) === time && instant.getTime() > now;
}

// Keep a stalled gateway from blocking the picker for its full 30-second timeout.
// Only repeat these idempotent reads, once, with exactly the same selection.
export async function readCalendarData(endpoint: 'time-slots' | 'unavailable-dates', params: URLSearchParams, parent: AbortSignal): Promise<{ slots?: TimeSlot[]; unavailableDates?: string[] }> {
  const url = `/api/availability/${endpoint}?${params}`;
  for (let attempt = 0; attempt < 2 && !parent.aborted; attempt++) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const timer = setTimeout(cancel, 7000);
    parent.addEventListener('abort', cancel, { once: true });
    try {
      const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
      if (!res.ok) {
        if (attempt === 0 && [502, 503, 504].includes(res.status)) continue;
        throw new Error('Failed to fetch availability');
      }
      return await res.json();
    } catch (err) {
      if (parent.aborted || !controller.signal.aborted || attempt !== 0) throw err;
    } finally {
      clearTimeout(timer);
      parent.removeEventListener('abort', cancel);
    }
  }
  throw new Error('Availability request cancelled');
}

export async function readAvailability(key: string, base: { salon_id: string; staff_id: string; service_ids: string; option_ids?: string; bundle_id?: string }, date: string, duration: number, signal: AbortSignal): Promise<Availability | null> {
  const params = new URLSearchParams({ ...base, date, duration_minutes: String(duration) });
  const [slotData, dateData] = await Promise.all([
    readCalendarData('time-slots', params, signal),
    readCalendarData('unavailable-dates', new URLSearchParams(base), signal),
  ]);
  if (!Array.isArray(slotData.slots) || !Array.isArray(dateData.unavailableDates) || !slotData.slots.every((s: TimeSlot) => typeof s.time === 'string' && typeof s.startsAt === 'string' && Number.isFinite(Date.parse(s.startsAt)))) throw new Error('Invalid availability response');
  if (signal.aborted) return null;
  return { key, slots: slotData.slots.map((s: TimeSlot) => ({ time: s.time, startsAt: new Date(s.startsAt).toISOString(), available: s.isAvailable === true })), unavailableDates: new Set(dateData.unavailableDates) };
}

export function pickerSlots(slots: Availability['slots']) {
  const counts = new Map<string, number>();
  for (const slot of slots) counts.set(slot.time, (counts.get(slot.time) ?? 0) + 1);
  const offset = new Intl.DateTimeFormat('en', { timeZone: 'Europe/Zurich', timeZoneName: 'shortOffset' });
  return slots.map((slot) => ({ ...slot, id: slot.startsAt, label: (counts.get(slot.time) ?? 0) > 1
    ? `${slot.time} ${offset.formatToParts(new Date(slot.startsAt)).find((part) => part.type === 'timeZoneName')?.value ?? ''}`
    : slot.time }));
}

// Local-parts yyyy-mm-dd (timezone-safe — avoids UTC date shift).
const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;

export default function DateTimeStep({ salonId, staffList, nextStep = 'confirm' }: DateTimeStepProps) {
  const tDate = useTranslations('booking.dateSelection');
  const tTime = useTranslations('booking.timeSelection');
  const tStaff = useTranslations('staffPicker') as any;
  const tToasts = useTranslations('toasts');
  const { formData, updateFormData, goToStep } = useBooking();

  const [availability, setAvailability] = useState<Availability | null>(null);
  const [calendarDates, setCalendarDates] = useState<{ key: string; dates: Set<string> } | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [isChecking, setIsChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const date = formData.selectedDate ? ymd(formData.selectedDate) : null;
  const serviceIds = formData.services.map((s) => s.id).join(',');
  const optionIds = formData.services.flatMap((s) => s.optionId ? [s.optionId] : []).join(',');
  const bundleId = formData.bundleId;
  const calendarKey = JSON.stringify([salonId, formData.selectedStaffId, serviceIds, optionIds, bundleId]);
  const key = JSON.stringify([salonId, formData.selectedStaffId, serviceIds, optionIds, bundleId, formData.totalDuration, date]);
  const currentAvailability = availability?.key === key ? availability : null;
  const validSelection = isAvailableSelection(currentAvailability, key, date, formData.selectedTime, formData.selectedStartAt, now);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Populate the calendar before a date is selected, as well as verifying the
  // selected day together with its slots below.
  useEffect(() => {
    if (date || !serviceIds) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ salon_id: salonId, staff_id: formData.selectedStaffId === 'any' ? '' : formData.selectedStaffId, service_ids: serviceIds, ...(optionIds ? { option_ids: optionIds } : {}), ...(bundleId ? { bundle_id: bundleId } : {}) });
    readCalendarData('unavailable-dates', params, controller.signal)
      .then((data) => {
        if (!Array.isArray(data.unavailableDates)) throw new Error('Invalid unavailable dates');
        if (!controller.signal.aborted) setCalendarDates({ key: calendarKey, dates: new Set(data.unavailableDates) });
      })
      .catch((err) => {
        if (!controller.signal.aborted) console.error('[DateTimeStep] Failed to fetch unavailable dates:', err);
      });
    return () => controller.abort();
  }, [calendarKey, date, formData.selectedStaffId, salonId, serviceIds, optionIds, bundleId]);

  useEffect(() => {
    if (!date || !serviceIds || formData.totalDuration <= 0) return;
    const controller = new AbortController();
    const fetchTimeSlots = async () => {
      setLoadingKey(key);
      setSlotsError(null);
      setAvailability(null);
      try {
        const base = {
          salon_id: salonId,
          staff_id: formData.selectedStaffId === 'any' ? '' : formData.selectedStaffId,
          service_ids: serviceIds,
          ...(optionIds ? { option_ids: optionIds } : {}),
          ...(bundleId ? { bundle_id: bundleId } : {}),
        };
        const result = await readAvailability(key, base, date, formData.totalDuration, controller.signal);
        if (result && !controller.signal.aborted) setAvailability(result);
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error('[DateTimeStep] Failed to fetch time slots:', err);
        setSlotsError(tTime('errorFetchingSlots'));
        setAvailability(null);
      } finally {
        if (!controller.signal.aborted) setLoadingKey(null);
      }
    };
    fetchTimeSlots();
    return () => controller.abort();
  }, [salonId, formData.selectedStaffId, formData.totalDuration, serviceIds, optionIds, bundleId, date, key, retry, tTime]);

  const handleContinue = () => {
    if (!formData.selectedDate) {
      setError(tDate('selectDate'));
      return;
    }
    if (!isAvailableSelection(currentAvailability, key, date, formData.selectedTime, formData.selectedStartAt)) {
      setError(tTime('selectTime'));
      return;
    }
    setIsChecking(true);
    goToStep(nextStep);
    setIsChecking(false);
  };

  // Booking selection (JS Date) <-> primitive value (CalendarDate).
  const handlePickerChange = ({ date, time }: { date: CalendarDate | null; time: string | null }) => {
    setError(null);
    const selected = currentAvailability?.slots.find((slot) => slot.startsAt === time && slot.available);
    updateFormData({
      selectedDate: date ? new Date(date.year, date.month - 1, date.day) : null,
      selectedTime: selected?.time ?? null,
      selectedStartAt: selected?.startsAt ?? null,
    });
  };

  const selectedStaff =
    formData.selectedStaffId && formData.selectedStaffId !== 'any'
      ? staffList.find((s) => s.id === formData.selectedStaffId) ?? null
      : null;

  // ENTER RECIPE (MOTION.md, owner-approved 2026-07-09), applied to the picker block
  // only, not the `pb-28` root: the root also contains the fixed bottom CTA bar, and a
  // resting `filter: blur(0px)` never collapses to `none` (framer-motion only special
  // cases `transform`), so it would establish a containing block and detach the bar
  // from the viewport. This block has no `position: fixed` descendant, so it is safe.
  const enterMotion = useEnterMotion();

  return (
    <div className="pb-28">
      <motion.div {...enterMotion}> {/* mockup-ok: approved /dev/motion-recipe ENTER RECIPE */}
      {/* Stylist pill, opens the staff step. Date affordances live in the picker below. */}
      <div className="flex items-center gap-3 pt-1">
        <button
          type="button"
          onClick={() => goToStep(staffList.length > 1 ? 'staff' : 'services-staff')}
          className="flex items-center gap-2 rounded-full border border-s-border py-1.5 pl-1.5 pr-3 transition-colors hover:border-s-ink/25"
        >
          <span className="grid h-7 w-7 place-items-center overflow-hidden rounded-full border border-s-border bg-white"> {/* mockup-ok: owner-specified fix, icon was blending into the sunken background */}
            {selectedStaff?.avatar_url ? (
              <Image
                src={selectedStaff.avatar_url}
                alt=""
                width={28}
                height={28}
                className="h-full w-full object-cover"
              />
            ) : (
              <Users size={14} strokeWidth={1.6} className="text-s-ink-2" />
            )}
          </span>
          <span className="text-[14px] font-[500] leading-5 text-s-ink">
            {selectedStaff ? selectedStaff.name : tStaff('any')}
          </span>
          <ChevronDown size={16} strokeWidth={1.9} className="text-s-ink-2" />
        </button>
      </div>

      {/* Date + time, shared DateTimePicker primitive (strip layout, ink selection).
          Replaces the bespoke day-strip + slot grid + month-popup that used to live
          here; the primitive now owns the strip, the grouped slots, the loading/empty
          states, and the "more dates" month sheet. Booking keeps the orchestration
          (slot fetch, context, waitlist, CTA) below. */}
      <div className="mt-7">
        <DateTimePicker
          value={{
            date: formData.selectedDate ? parseDate(ymd(new Date(formData.selectedDate))) : null,
            time: formData.selectedStartAt ?? null,
          }}
          onChange={handlePickerChange}
          dateLayout="strip"
          selectedTone="ink"
          slots={pickerSlots(currentAvailability?.slots ?? [])}
          isLoadingSlots={loadingKey === key}
          minDate={today('Europe/Zurich')}
          isDateDisabled={(d) => (currentAvailability?.unavailableDates ?? (calendarDates?.key === calendarKey ? calendarDates.dates : undefined))?.has(d.toString()) ?? false}
          dateLabel={tDate('pickDate')}
          timeLabel={tTime('title')}
          labels={{
            morning: tTime('morning'),
            afternoon: tTime('afternoon'),
            evening: tTime('evening'),
            availableTimes: tTime('title'),
            pickDay: tTime('selectDateFirst'),
            pickDayHint: tTime('timesAppearHere'),
            noSlots: tTime('noSlotsAvailable'),
            moreDates: tDate('pickDate'),
          }}
          emptySlotContent={
            slotsError ? (
              <div className="py-4 text-center text-[14px] font-[400] leading-5 text-s-ink-2"><p>{slotsError}</p><button type="button" onClick={() => setRetry((n) => n + 1)}>{tToasts('retry')}</button></div>
            ) : (
              <div className="py-8 text-center">
                <Clock size={36} className="mx-auto mb-2 text-s-ink-2" /> {/* mockup-ok: owner-specified fix, icon was near-invisible at /20 opacity */}
                <p className="text-[14px] font-[400] leading-5 text-s-ink-2">{tTime('noSlotsAvailable')}</p>
              </div>
            )
          }
        />
      </div>
      </motion.div>

      {/* Waitlist removed 2026-10-07 (owner: "remove this join the waitlist ... adds a friction that
          makes no sense"). WaitlistModal and the waitlist API stay in the codebase. */}

      {error && (
        <p className="mt-4 text-center text-[14px] font-[400] leading-5 text-s-error">{error}</p>
      )}

      {/* Bottom CTA */}
      <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-s-border bg-[--raised]">
        <div className="max-w-2xl mx-auto px-4 py-3">
          <button
            onClick={handleContinue}
            disabled={!validSelection || isChecking}
            className="flex w-full items-center justify-center gap-2 rounded-btn bg-s-ink py-3.5 font-heading text-[15px] font-[600] text-white transition-[transform,filter] duration-150 hover:brightness-[1.06] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isChecking && <Spinner size="sm" invert />}
            {tDate('continue')}
          </button>
        </div>
      </div>

    </div>
  );
}
