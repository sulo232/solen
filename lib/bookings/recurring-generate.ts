// lib/bookings/recurring-generate.ts
//
// Shared generation logic for `recurring_booking_rules`, ported from the retired Supabase
// Edge Function `recurring-booking-processor`. Last live source read end to end at git sha
// bd67f9e43, path supabase/functions/recurring-booking-processor/index.ts (added 386361a45,
// deleted in the dead-code sweep 71d1c2522). That function ran daily, found active rules
// whose `next_booking_date` fell within the next 7 days, tried to auto-book a matching
// available slot, advanced `next_booking_date` by the rule's frequency either way, and
// emailed the customer (confirmation on success, a "couldn't book" notice on failure).
//
// `app/api/bookings/recurring/route.ts` owns RULE
// CREATION: it creates the rule and books the FIRST occurrence at signup time. This file
// owns ONGOING generation for existing rules and is called only from
// app/api/cron/recurring-bookings/route.ts.
//
// Every column read/written here (recurring_booking_rules.*, availability_slots.*,
// bookings.is_recurring/recurring_group_id/price_paid/is_first_visit, profiles.email/
// locale/is_first_visit_default, services.name_*/price) is confirmed present in the live
// column snapshot, _inventory/_db-columns.json.
//
// One deliberate improvement over the retired function: slot claiming goes through
// `claimSlot` (lib/bookings/claim-slot.ts), the shared compare-and-set helper every other
// booking-write path (create, reschedule, express-rebook) already uses and whose own doc
// comment names "recurring" as an intended caller. The retired function's slot flip was an
// unguarded `.update()` with no precondition, the same double-booking race `claimSlot` was
// written to close everywhere else; reusing it here closes it for this path too instead of
// reintroducing it. Owner email lookup uses `profiles.email/locale` (the batched pattern
// every other cron in this repo, e.g. app/api/cron/salon-onboarding/route.ts, already uses)
// instead of the retired function's `auth.admin.getUserById`, which does the same job.

import { claimSlot } from "@/lib/bookings/claim-slot";
import { checkSalonBookingGate, SALON_GATE_COLUMNS, type SalonGateFields, type SalonGateResult } from "@/lib/bookings/salon-booking-gate";
import { isViewerAdmin } from "@/lib/salon-visibility";
import { zurichCalendarRange, zurichYmd } from "@/lib/time/zurich";
import { sendEmail, recurringConfirmation, recurringFailed } from "@/lib/email";
import type { EmailLocale } from "@/lib/email";
import type { createAdminSupabaseClient } from "@/lib/supabase";

type AdminClient = ReturnType<typeof createAdminSupabaseClient>;

/** The rule's next occurrence: `ymd` (YYYY-MM-DD) advanced by one interval. UTC date math, so the
 *  result does not depend on the server's time zone or a DST change inside the interval. */
export function advanceYmd(ymd: string, frequency: string, customDays?: number | null): string {
  const next = new Date(ymd + "T00:00:00Z");
  if (frequency === "weekly") next.setUTCDate(next.getUTCDate() + 7);
  else if (frequency === "biweekly") next.setUTCDate(next.getUTCDate() + 14);
  else if (frequency === "monthly") next.setUTCMonth(next.getUTCMonth() + 1);
  else if (frequency === "custom") next.setUTCDate(next.getUTCDate() + (customDays ?? 7));
  return next.toISOString().slice(0, 10);
}

export interface RecurringGenerateResult {
  processed: number;
  booked: number;
  failed: number;
  errors: string[];
}

export async function generateRecurringBookings(admin: AdminClient): Promise<RecurringGenerateResult> {
  const result: RecurringGenerateResult = { processed: 0, booked: 0, failed: 0, errors: [] };

  const now = new Date();
  const sevenDaysFromNow = zurichYmd(new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000));

  const { data: rules, error: rulesError } = await admin
    .from("recurring_booking_rules")
    .select("id, user_id, salon_id, service_id, staff_member_id, frequency, custom_interval_days, next_booking_date")
    .eq("is_active", true)
    .lte("next_booking_date", sevenDaysFromNow);

  if (rulesError) {
    console.error("[recurring-generate] fetch rules failed:", rulesError.message);
    result.errors.push(`fetch rules: ${rulesError.message}`);
    return result;
  }
  if (!rules || rules.length === 0) return result;

  const salonIds = Array.from(new Set(rules.map((r) => r.salon_id)));
  const serviceIds = Array.from(new Set(rules.map((r) => r.service_id)));
  const userIds = Array.from(new Set(rules.map((r) => r.user_id)));

  const [{ data: salons, error: salonsError }, { data: services }, { data: profiles }] = await Promise.all([
    admin.from("salons").select(`id, name, ${SALON_GATE_COLUMNS}`).in("id", salonIds),
    admin.from("services").select("id, name_de, name_en, name_fr, name_it, price").in("id", serviceIds),
    admin.from("profiles").select("id, email, locale, is_first_visit_default").in("id", userIds),
  ]);

  // Without the salon rows no gate can run; book nothing and say why (not "salon not loaded" x N).
  if (salonsError) {
    result.errors.push(`salons read failed: ${salonsError.message}`);
    return result;
  }
  const salonById = new Map(((salons ?? []) as unknown as (SalonGateFields & { id: string; name: string | null })[]).map((s) => [s.id, s]));
  const serviceById = new Map((services ?? []).map((s) => [s.id, s]));
  const profileById = new Map((profiles ?? []).map((p) => [p.id, p]));

  for (const rule of rules) {
    result.processed++;
    const salon = salonById.get(rule.salon_id);
    const service = serviceById.get(rule.service_id);
    const profile = profileById.get(rule.user_id);
    const locale: EmailLocale = (profile?.locale as EmailLocale) ?? "de";
    const serviceNames = service as unknown as Record<string, string> | undefined;
    const serviceName = serviceNames?.[`name_${locale}`] ?? serviceNames?.name_de ?? "Service";
    const salonName = salon?.name ?? "Salon";

    // The rule's date is a Zurich calendar day; never offer a slot that has already started.
    const day = zurichCalendarRange(rule.next_booking_date, rule.next_booking_date);
    if (!day) {
      result.failed++;
      result.errors.push(`rule ${rule.id}: invalid next_booking_date ${rule.next_booking_date}`);
      continue;
    }
    const windowStart = day.start > now.toISOString() ? day.start : now.toISOString();

    let slotQuery = admin
      .from("availability_slots")
      .select("id, starts_at, ends_at, staff_member_id, price_override")
      .eq("salon_id", rule.salon_id)
      .eq("service_id", rule.service_id)
      .eq("status", "available")
      .gte("starts_at", windowStart)
      .lt("starts_at", day.end)
      .order("starts_at", { ascending: true })
      .limit(1);
    if (rule.staff_member_id) {
      slotQuery = slotQuery.eq("staff_member_id", rule.staff_member_id);
    }

    const { data: slots, error: slotError } = await slotQuery;
    if (slotError) {
      console.error(`[recurring-generate] rule ${rule.id}: slot query failed:`, slotError.message);
      result.errors.push(`rule ${rule.id}: slot query failed: ${slotError.message}`);
      continue;
    }
    const slot = slots?.[0];
    let booked = false;

    // Same salon gates as POST /api/bookings (recurring has no payment step, so in-person). Fail
    // closed when the salon row did not load: booking without the gates would be the old bug.
    if (!salon) {
      result.failed++;
      result.errors.push(`rule ${rule.id}: salon ${rule.salon_id} not loaded`);
      continue;
    }
    let gate: SalonGateResult;
    try {
      gate = await checkSalonBookingGate(salon, {
        slotStartsAt: slot?.starts_at ?? null,
        paymentMethod: "in_person",
        caller: { id: rule.user_id, isAdmin: () => isViewerAdmin(rule.user_id, { throwOnError: true }) },
      });
    } catch (err) {
      // The admin-role read failed, so "hidden salon, not admin" is unproven: deactivating the
      // series on it would be permanent. Leave the rule untouched (no advance, no email) so the
      // next run retries, and go red.
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[recurring-generate] rule ${rule.id}: salon gate failed:`, msg);
      result.errors.push(`rule ${rule.id}: salon gate failed, rule left for retry: ${msg}`);
      continue;
    }
    if (!gate.ok) {
      result.failed++;
      result.errors.push(`rule ${rule.id}: ${gate.code}`);
      if (gate.code === "SALON_NOT_FOUND" || gate.code === "ONLINE_PAYMENT_REQUIRED") {
        // Lasting conditions: stop the series instead of retrying (and failing) every day.
        const { error: stopError } = await admin.from("recurring_booking_rules").update({ is_active: false }).eq("id", rule.id);
        if (stopError) result.errors.push(`rule ${rule.id}: deactivate failed: ${stopError.message}`);
        continue;
      }
    }

    if (slot && gate.ok) {
      // Create the booking first, then CAS-claim the slot (same order as every other
      // booking-write path, e.g. app/api/bookings/route.ts), rolling the booking back if the
      // claim loses the race.
      const { data: booking, error: bookingError } = await admin
        .from("bookings")
        .insert({
          user_id: rule.user_id,
          salon_id: rule.salon_id,
          service_id: rule.service_id,
          staff_member_id: rule.staff_member_id ?? slot.staff_member_id,
          slot_id: slot.id,
          starts_at: slot.starts_at,
          ends_at: slot.ends_at,
          price_paid: slot.price_override ?? service?.price ?? 0,
          status: gate.bookingStatus,
          is_first_visit: profile?.is_first_visit_default ?? false,
          is_recurring: true,
          recurring_group_id: rule.id,
        })
        .select("id")
        .single();

      if (bookingError || !booking) {
        result.failed++;
        console.error(`[recurring-generate] rule ${rule.id}: booking insert failed:`, bookingError?.message);
        result.errors.push(`rule ${rule.id}: booking insert failed: ${bookingError?.message ?? "unknown"}`);
      } else {
        const { claimed, error: claimError } = await claimSlot(admin, slot.id, {
          booked_by: rule.user_id,
          booking_id: booking.id,
        });
        if (!claimed) {
          // Lost the race for the slot between our read and the claim (or a genuine
          // conflict). Roll back the just-inserted booking so nothing is left unheld,
          // matching the rollback-on-lost-claim idiom used in app/api/bookings/route.ts.
          // Logged unconditionally (not just when claimError is set), matching the
          // unconditional console.error in app/api/bookings/route.ts:655 for the
          // identical "0 rows matched, no error object" lost-race shape.
          console.error(`[recurring-generate] rule ${rule.id}: slot claim failed:`, claimError?.message ?? "lost race (0 rows matched, no error)");
          await admin.from("bookings").delete().eq("id", booking.id);
          result.failed++;
          result.errors.push(`rule ${rule.id}: lost race claiming slot ${slot.id}`);
        } else {
          booked = true;
          result.booked++;

          const { error: advanceError } = await admin.from("recurring_booking_rules")
            .update({ next_booking_date: advanceYmd(rule.next_booking_date, rule.frequency, rule.custom_interval_days) })
            .eq("id", rule.id);
          // Not advanced means tomorrow's run books this date again, so the run must go red.
          if (advanceError) result.errors.push(`rule ${rule.id}: advance after booking failed: ${advanceError.message}`);

          if (profile?.email) {
            try {
              await sendEmail(recurringConfirmation(
                profile.email,
                { frequency: rule.frequency, service: serviceName, salon: salonName },
                locale,
              ));
            } catch (err) {
              console.error(`[recurring-generate] rule ${rule.id}: confirmation email failed:`, err);
              result.errors.push(`rule ${rule.id}: confirmation email failed`);
            }
          }
        }
      }
    }

    if (!gate.ok || (!booked && !slot)) {
      // No slot found at all (the retired function's other branch), or the salon refused this date
      // (vacation, online booking off): notify the customer and still advance next_booking_date so
      // the series doesn't get stuck retrying a date with no capacity forever, exactly as the
      // retired function did.
      if (profile?.email) {
        try {
          await sendEmail(recurringFailed(
            profile.email,
            { service: serviceName, salon: salonName, date: rule.next_booking_date },
            locale,
          ));
        } catch (err) {
          console.error(`[recurring-generate] rule ${rule.id}: failure email failed:`, err);
          result.errors.push(`rule ${rule.id}: failure email failed`);
        }
      }

      const { error: advanceError } = await admin.from("recurring_booking_rules")
        .update({ next_booking_date: advanceYmd(rule.next_booking_date, rule.frequency, rule.custom_interval_days) })
        .eq("id", rule.id);
      if (advanceError) result.errors.push(`rule ${rule.id}: advance failed: ${advanceError.message}`);
    }
  }

  return result;
}
