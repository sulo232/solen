export const dynamic = "force-dynamic";
export const runtime = "nodejs";
import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getServerEnv } from "@/lib/env";
import { verifyCronSecret } from "@/lib/cron-auth";
import { zurichWallClockToUtc } from "@/lib/time/zurich";
import { withCronRun } from "@/lib/cron-run";
import { classifyOverlapBlocks } from "@/lib/slots/overlap";
import { runWithConcurrency } from "@/lib/concurrency";
import { createHash } from "node:crypto";

// shortcut: a fixed share of Netlify's ~30s function limit (a 502 at 30.5s measured
// 2026-11-17), leaving room for the capacity passes; a cut-short run reports the
// deferred rows and the next night continues. Move generation into SQL if one night stops being enough.
const GENERATE_BUDGET_MS = 18_000;
const READ_CONCURRENCY = 4;
const INSERT_CHUNK = 1000;
const INSERT_CONCURRENCY = 4;

// Same value as slot_day_key_summary.key_sum: sum of the first 32 bits of md5(staff|service|epoch seconds).
// Max ~13k rows a day x 2^32 stays well inside Number's exact range.
function keySum(rows: { staff_member_id: string; service_id: string; starts_at: string }[]): number {
  let sum = 0;
  for (const r of rows) {
    const key = `${r.staff_member_id}|${r.service_id}|${Math.round(Date.parse(r.starts_at) / 1000)}`;
    sum += parseInt(createHash("md5").update(key).digest("hex").slice(0, 8), 16);
  }
  return sum;
}

// Cron: Generate availability_slots from staff_schedules. Nightly.
// Bridges staff_schedules -> availability_slots for the next 30 days.

// staff_schedules times are SWISS WALL-CLOCK. zurichWallClockToUtc (lib/time/zurich)
// resolves wall-clock -> true UTC via the zone offset at that moment (DST-safe), shared
// with the manual dashboard slot-create paths so both write the same instant convention.
export async function GET(req: NextRequest) {
  const cronSecret = getServerEnv().CRON_SECRET;
  if (!cronSecret) return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 503 });
  const authHeader = req.headers.get("authorization");
  if (!(await verifyCronSecret(authHeader, cronSecret))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return withCronRun("generate-slots", async () => {
  const admin = createAdminSupabaseClient();
  const now = new Date();
  const thirtyDaysFromNow = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  // Get all active salons (include categories for nail station limiting)
  const { data: salons, error: salonsError } = await admin
    .from("salons")
    .select("id, categories, vacation_start, vacation_end")
    .eq("is_active", true);
  if (salonsError) throw new Error(`salons read failed: ${salonsError.message}`);

  const errors: string[] = [];
  let totalGenerated = 0;
  // RING 3b: lightweight stage timing + counts, returned in `stages` below
  // (passes through withCronRun into the response body for the GH-actions
  // log; cron_runs itself only stores ok/processed/duration_ms/errors).
  let slotsChecked = 0;
  let daysSkipped = 0;
  let rowsDeferred = 0;
  const slotGenStartedAt = Date.now();
  const todayStr = now.toISOString().split("T")[0];
  const lastDayStr = thirtyDaysFromNow.toISOString().split("T")[0];

  type SlotRow = { salon_id: string; staff_member_id: string; service_id: string; starts_at: string; ends_at: string; status: "available" };
  const pendingDays: { day: string; rows: SlotRow[] }[] = [];

  // Batched per salon (2026-11-17): the old per-staff, per-time SELECT+INSERT loop sent
  // ~60k sequential queries and hit Netlify's 30s limit every night (502, no cron_runs
  // row), so no salon got new slots. Now: 2 parallel read rounds per salon, a per-day
  // row count to skip days already complete, and bulk inserts that ignore duplicates.
  const salonResults = await runWithConcurrency(salons ?? [], READ_CONCURRENCY, async (salon) => {
    const [closuresRes, servicesRes, staffRes, summaryRes] = await Promise.all([
      admin.from("salon_closures").select("start_date, end_date").eq("salon_id", salon.id).gte("end_date", todayStr),
      admin.from("services").select("id, duration_minutes, buffer_minutes").eq("salon_id", salon.id),
      admin.from("staff_members").select("id").eq("salon_id", salon.id).eq("is_active", true),
      // "as any": slot_day_key_summary (migration 20261117115618) is not in lib/database.types.ts yet.
      admin.rpc("slot_day_key_summary" as any, { p_salon_id: salon.id, p_from: todayStr, p_to: lastDayStr }),
    ]);
    for (const [what, res] of [["closures", closuresRes], ["services", servicesRes], ["staff", staffRes], ["day summary", summaryRes]] as const) {
      if (res.error) throw new Error(`salon ${salon.id} ${what} read failed: ${res.error.message}`);
    }

    const closureDates = new Set<string>();
    for (const c of closuresRes.data ?? []) {
      const start = new Date(c.start_date);
      const end = new Date(c.end_date);
      for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        closureDates.add(d.toISOString().split("T")[0]);
      }
    }

    // All salon services (fallback list for staff with no explicit mappings).
    const salonServices = servicesRes.data ?? [];
    const salonServiceIds = salonServices.map((s) => s.id);
    // Per-service duration+buffer, keyed by service_id: used so each generated
    // slot row's ends_at reflects its own service, not one shared per-staff value.
    const salonServiceDuration = new Map<string, number>();
    for (const s of salonServices) {
      salonServiceDuration.set(s.id, (s.duration_minutes ?? 60) + (s.buffer_minutes ?? 0));
    }

    const staffIds = (staffRes.data ?? []).map((s) => s.id);
    if (!staffIds.length) return;

    // shortcut: one .in() read per table relies on a salon having < 1000 rows in each
    // (largest live salon 2026-11-17: 48 staff_services links, 24 schedules); page these if a salon nears that.
    const [schedRes, offRes, breaksRes, staffSvcRes] = await Promise.all([
      admin.from("staff_schedules").select("*").in("staff_member_id", staffIds),
      admin.from("staff_time_off").select("staff_member_id, start_date, end_date").in("staff_member_id", staffIds).eq("status", "approved").gte("end_date", todayStr),
      admin.from("staff_breaks").select("staff_member_id, day_of_week, start_time, end_time").in("staff_member_id", staffIds),
      admin.from("staff_services").select("staff_member_id, service_id, services(duration_minutes, buffer_minutes)").in("staff_member_id", staffIds),
    ]);
    for (const [what, res] of [["schedules", schedRes], ["time off", offRes], ["breaks", breaksRes], ["staff services", staffSvcRes]] as const) {
      if (res.error) throw new Error(`salon ${salon.id} ${what} read failed: ${res.error.message}`);
    }
    const byStaff = <T extends { staff_member_id: string | null }>(rows: T[] | null) => {
      const m = new Map<string, T[]>();
      for (const r of rows ?? []) if (r.staff_member_id) m.set(r.staff_member_id, [...(m.get(r.staff_member_id) ?? []), r]);
      return m;
    };
    const schedulesByStaff = byStaff(schedRes.data);
    const timeOffByStaff = byStaff(offRes.data);
    const breaksByStaff = byStaff(breaksRes.data);
    const staffServicesByStaff = byStaff(staffSvcRes.data);

    // Candidate rows for this salon, keyed by the date the loop below generates for.
    const byDay = new Map<string, SlotRow[]>();

    for (const staffId of staffIds) {
      const schedules = schedulesByStaff.get(staffId) ?? [];
      if (!schedules.length) continue;

      const offDates = new Set<string>();
      for (const to of timeOffByStaff.get(staffId) ?? []) {
        const start = new Date(to.start_date);
        const end = new Date(to.end_date);
        for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
          offDates.add(d.toISOString().split("T")[0]);
        }
      }

      const breaks = breaksByStaff.get(staffId) ?? [];
      const staffServices = staffServicesByStaff.get(staffId) ?? [];

      // Default to 60 min slots if no services assigned (grid step only; each row's
      // own ends_at below is derived per-service, see the duration map)
      const slotDuration = staffServices[0]
        ? ((staffServices[0].services as any)?.duration_minutes ?? 60) + ((staffServices[0].services as any)?.buffer_minutes ?? 0)
        : 60;

      // Per-service duration+buffer for this staff member's mapped services.
      const staffServiceDuration = new Map<string, number>();
      for (const s of staffServices) {
        staffServiceDuration.set(s.service_id, ((s.services as any)?.duration_minutes ?? 60) + ((s.services as any)?.buffer_minutes ?? 0));
      }

      // Generate slots for next 30 days
      for (let d = new Date(now); d < thirtyDaysFromNow; d.setDate(d.getDate() + 1)) {
        const dateStr = d.toISOString().split("T")[0];
        const dayOfWeek = d.getDay(); // 0=Sun

        // Skip closures, time off, and the salon's vacation range
        const onVacation = !!(salon.vacation_start && salon.vacation_end && dateStr >= salon.vacation_start && dateStr <= salon.vacation_end);
        if (closureDates.has(dateStr) || offDates.has(dateStr) || onVacation) continue;

        // Find schedule for this day. is_working defaults to true, so treat
        // null/undefined as working; only an explicit false skips generation.
        const schedule = schedules.find((s) => s.day_of_week === dayOfWeek && s.is_working !== false);
        if (!schedule) continue;

        // Check alternate week parity if applicable
        if (schedule.is_alternate_week) {
          const weekNum = Math.floor((d.getTime() - new Date("2026-01-05").getTime()) / (7 * 24 * 60 * 60 * 1000));
          if (weekNum % 2 !== (schedule.alternate_week_parity ?? 0)) continue;
        }

        // Generate time slots (schedule times are Zurich wall-clock, see helper above)
        const [startH, startM] = schedule.start_time.split(":").map(Number);
        const [endH, endM] = schedule.end_time.split(":").map(Number);

        let slotStart = zurichWallClockToUtc(dateStr, startH, startM);
        const dayEnd = zurichWallClockToUtc(dateStr, endH, endM);

        // Get breaks for this day
        const dayBreaks = breaks.filter((b) => b.day_of_week === dayOfWeek);

        while (slotStart.getTime() + slotDuration * 60000 <= dayEnd.getTime()) {
          const slotEnd = new Date(slotStart.getTime() + slotDuration * 60000);

          // Skip slots already in the past (today's earlier hours) so the cron never
          // (re)generates bookable inventory for a time that has already passed.
          if (slotStart.getTime() <= now.getTime()) {
            slotStart = slotEnd;
            continue;
          }

          // Skip if overlaps with a break
          const overlapsBreak = dayBreaks.some((b) => {
            const [bsH, bsM] = b.start_time.split(":").map(Number);
            const [beH, beM] = b.end_time.split(":").map(Number);
            const breakStart = zurichWallClockToUtc(dateStr, bsH, bsM);
            const breakEnd = zurichWallClockToUtc(dateStr, beH, beM);
            return slotStart < breakEnd && slotEnd > breakStart;
          });

          if (!overlapsBreak) {
            // One row PER mapped service (the consumer booking API resolves by
            // salon+service+starts_at; first-service-only rows 409'd every other
            // service). Matches the seed shape: N service rows per time.
            // service_id is NOT NULL; staff with no mappings can do ALL salon
            // services (same convention as the booking staff filter).
            const serviceIds: string[] = staffServices.length
              ? staffServices.map((s) => s.service_id)
              : salonServiceIds;
            if (!serviceIds.length) { slotStart = slotEnd; continue; }

            slotsChecked++;
            const dayRows = byDay.get(dateStr) ?? [];
            byDay.set(dateStr, dayRows);
            for (const service_id of serviceIds) {
              // ends_at from THIS service's own duration+buffer, not the shared
              // per-staff slotDuration (staff-service order is nondeterministic,
              // so slot[0]'s duration was stamping every other service wrong).
              const duration = staffServiceDuration.get(service_id) ?? salonServiceDuration.get(service_id) ?? slotDuration;
              dayRows.push({
                salon_id: salon.id,
                staff_member_id: staffId,
                service_id,
                starts_at: slotStart.toISOString(),
                ends_at: new Date(slotStart.getTime() + duration * 60000).toISOString(),
                status: "available",
              });
            }
          }

          slotStart = slotEnd;
        }
      }
    }

    // Candidates are Zurich wall-clock on dateStr, so the summary's Zurich-date bucket matches.
    // A day is skipped only when its stored rows have the same count AND the same key
    // fingerprint as its candidates, i.e. the stored set is exactly the candidate set.
    const stored = new Map(((summaryRes.data as { day: string; total: number; key_sum: number | string }[] | null) ?? []).map((r) => [r.day, r]));
    for (const [day, rows] of byDay) {
      const s = stored.get(day);
      if (s && s.total === rows.length && Number(s.key_sum) === keySum(rows)) { daysSkipped++; continue; }
      pendingDays.push({ day, rows });
    }
  });
  for (const r of salonResults) {
    if (r.status === "rejected") errors.push(r.reason instanceof Error ? r.reason.message : String(r.reason));
  }

  // Nearest days first across all salons, so a run cut short by the budget still fills the next days everywhere.
  pendingDays.sort((a, b) => a.day.localeCompare(b.day));
  const pendingRows = pendingDays.flatMap((p) => p.rows);
  const chunks: SlotRow[][] = [];
  for (let i = 0; i < pendingRows.length; i += INSERT_CHUNK) chunks.push(pendingRows.slice(i, i + INSERT_CHUNK));

  const insertResults = await runWithConcurrency(chunks, INSERT_CONCURRENCY, async (chunk) => {
    if (Date.now() - now.getTime() > GENERATE_BUDGET_MS) { rowsDeferred += chunk.length; return; }
    // Existing (salon, service, staff, starts_at) rows are skipped by availability_slots_dedup_uniq.
    const { error, count } = await admin.from("availability_slots").upsert(chunk, {
      onConflict: "salon_id,service_id,staff_member_id,starts_at",
      ignoreDuplicates: true,
      count: "exact",
    });
    if (error) throw new Error(`slot insert of ${chunk.length} rows from ${chunk[0].starts_at} failed: ${error.message}`);
    totalGenerated += count ?? 0;
  });
  for (const r of insertResults) {
    if (r.status === "rejected") errors.push(r.reason instanceof Error ? r.reason.message : String(r.reason));
  }
  if (rowsDeferred) errors.push(`time budget reached: ${rowsDeferred} candidate rows deferred to the next run`);

  const slotGenerationElapsedMs = Date.now() - slotGenStartedAt;

  // Post-processing: station limiting for nail salons
  // Block excess concurrent slots when more staff slots exist than physical stations
  //
  // Re-evaluated every pass: availability_slots.block_reason distinguishes this pass's
  // own blocks ('capacity') from a salon-owner manual block ('manual') or a vacation
  // block ('vacation'). Before recomputing, this salon's prior capacity blocks are
  // reverted back to available so the pass re-decides from a clean slate; manual/
  // vacation blocks are never touched (different block_reason), and booked slots are
  // never touched (different status).
  let nailSlotsChecked = 0;
  let nailSlotsBlocked = 0;
  const nailStartedAt = Date.now();

  for (const salon of salons ?? []) {
    if (!salon.categories?.includes("nails")) continue;
    try {
      const { data: stationConfig, error: configErr } = await admin
        .from("nail_stations").select("station_count, sterilization_buffer_minutes")
        .eq("salon_id", salon.id).maybeSingle();
      if (configErr) throw new Error(`nail_stations read failed: ${configErr.message}`);
      if (!stationConfig) continue;

      const stationCount = stationConfig.station_count;
      const bufferMs = (stationConfig.sterilization_buffer_minutes || 0) * 60 * 1000;

      // Revert this cron's own prior capacity blocks before re-applying the limit, so
      // this pass recomputes over the current concurrency instead of accumulating
      // forever. Scoped identically to the slot fetch below (same salon_id + future
      // window). Only rows THIS pass authored (status='blocked' AND
      // block_reason='capacity') are touched.
      const { error: revertErr } = await admin
        .from("availability_slots")
        .update({ status: "available", block_reason: null })
        .eq("salon_id", salon.id)
        .eq("status", "blocked")
        .eq("block_reason", "capacity")
        .gte("starts_at", now.toISOString());
      // Stop here on a failed revert: re-blocking over a partial revert would over-block.
      if (revertErr) throw new Error(`capacity-block revert failed: ${revertErr.message}`);

      // Get all future available slots for this salon
      const { data: slots, error: slotsErr } = await admin
        .from("availability_slots")
        .select("id, starts_at, ends_at")
        .eq("salon_id", salon.id)
        .eq("status", "available")
        .gte("starts_at", now.toISOString())
        .order("starts_at", { ascending: true });
      if (slotsErr) throw new Error(`slot read failed: ${slotsErr.message}`);

      if (!slots?.length) continue;

      nailSlotsChecked += slots.length;

      // RING 3b: the O(n^2) all-pairs scan (for each slot, filter the whole
      // array for overlap) is replaced by an O(n log n) sort + bounded-window
      // classification. Same "concurrent count + 1 > capacity" decision per
      // slot, same blocked-id set; see lib/slots/overlap.ts for the preserved
      // predicate and scripts/ring3b-kill-test.ts for the equivalence proof
      // (old O(n^2) logic copied verbatim vs this call, diffed on synthetic
      // + randomized inputs).
      const blockedIds = classifyOverlapBlocks(slots, bufferMs, stationCount);
      nailSlotsBlocked += blockedIds.size;
      for (const id of blockedIds) {
        const { error: blockErr } = await admin.from("availability_slots")
          .update({ status: "blocked", block_reason: "capacity" })
          .eq("id", id);
        if (blockErr) errors.push(`nail capacity block failed for salon ${salon.id} slot ${id}: ${blockErr.message}`);
      }
    } catch (err) {
      // Station check failure must NEVER break slot generation for other salons, but it is a
      // red run: the salon may be left over its station capacity until the next pass.
      console.error(`[generate-slots] Station limiting failed for salon ${salon.id}:`, err);
      errors.push(`nail station limiting failed for salon ${salon.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const nailElapsedMs = Date.now() - nailStartedAt;

  // Post-processing: chair limiting for barbershops
  // Same re-evaluate-every-pass approach as the nail-station pass above: revert this
  // cron's own prior capacity blocks ('capacity') before recomputing, never touching
  // manual ('manual') or vacation ('vacation') blocks or booked slots.
  let barberSlotsChecked = 0;
  let barberSlotsBlocked = 0;
  const barberStartedAt = Date.now();

  for (const salon of salons ?? []) {
    if (!salon.categories?.includes("barbershop")) continue;
    try {
      const { data: chairConfig, error: configErr } = await admin
        .from("barber_chairs").select("chair_count, buffer_minutes")
        .eq("salon_id", salon.id).maybeSingle();
      if (configErr) throw new Error(`barber_chairs read failed: ${configErr.message}`);
      if (!chairConfig) continue;

      const chairCount = chairConfig.chair_count;
      const bufferMs = (chairConfig.buffer_minutes || 0) * 60 * 1000;

      // Revert this cron's own prior capacity blocks before re-applying the limit
      // (same reasoning + scope as the nail-station pass above).
      const { error: revertErr } = await admin
        .from("availability_slots")
        .update({ status: "available", block_reason: null })
        .eq("salon_id", salon.id)
        .eq("status", "blocked")
        .eq("block_reason", "capacity")
        .gte("starts_at", now.toISOString());
      // Stop here on a failed revert: re-blocking over a partial revert would over-block.
      if (revertErr) throw new Error(`capacity-block revert failed: ${revertErr.message}`);

      const { data: slots, error: slotsErr } = await admin
        .from("availability_slots")
        .select("id, starts_at, ends_at")
        .eq("salon_id", salon.id)
        .eq("status", "available")
        .gte("starts_at", now.toISOString())
        .order("starts_at", { ascending: true });
      if (slotsErr) throw new Error(`slot read failed: ${slotsErr.message}`);

      if (!slots?.length) continue;

      barberSlotsChecked += slots.length;

      // RING 3b: same O(n log n) replacement as the nail pass above (identical
      // predicate, see lib/slots/overlap.ts + scripts/ring3b-kill-test.ts).
      const blockedIds = classifyOverlapBlocks(slots, bufferMs, chairCount);
      barberSlotsBlocked += blockedIds.size;
      for (const id of blockedIds) {
        const { error: blockErr } = await admin.from("availability_slots")
          .update({ status: "blocked", block_reason: "capacity" })
          .eq("id", id);
        if (blockErr) errors.push(`barber capacity block failed for salon ${salon.id} slot ${id}: ${blockErr.message}`);
      }
    } catch (err) {
      console.error(`[generate-slots] Chair limiting failed for salon ${salon.id}:`, err);
      errors.push(`barber chair limiting failed for salon ${salon.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const barberElapsedMs = Date.now() - barberStartedAt;

  return {
    generated: totalGenerated,
    processed: totalGenerated,
    ...(errors.length ? { errors } : {}),
    // RING 3b: per-stage timing + counts for the GH-actions cron log (not
    // persisted to cron_runs, which only keeps ok/processed/duration_ms/errors).
    stages: {
      slotGeneration: { elapsedMs: slotGenerationElapsedMs, slotsChecked, daysSkipped, rowsDeferred, slotsInserted: totalGenerated },
      nailCapacity: { elapsedMs: nailElapsedMs, slotsChecked: nailSlotsChecked, slotsBlocked: nailSlotsBlocked },
      barberCapacity: { elapsedMs: barberElapsedMs, slotsChecked: barberSlotsChecked, slotsBlocked: barberSlotsBlocked },
    },
  };
  });
}
