export const dynamic = "force-dynamic";
export const runtime = "edge";
import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { sendEmail, rebookingNudge } from "@/lib/email";
import type { EmailLocale, EmailPayload } from "@/lib/email";
import { getServerEnv } from "@/lib/env";
import { verifyCronSecret } from "@/lib/cron-auth";
import { withCronRun } from "@/lib/cron-run";
import { runWithConcurrency } from "@/lib/concurrency";
import { readAllPages } from "@/lib/db/read-all-pages";
import { localizedField } from "@/lib/i18n/localized-field";

// Candidate read bound: 6 pages x 500 completed bookings per run. IN-lists are chunked so a long id
// list never overruns the request-line limit.
const BOOKING_PAGE_SIZE = 500;
const BOOKING_MAX_PAGES = 6;
const IN_CHUNK = 100;

// RING 3a: caps a per-item errors[] array so a bad batch never floods cron_runs.
function capErrors(errs: string[], max = 20): string[] {
  if (errs.length <= max) return errs;
  return [...errs.slice(0, max), `...and ${errs.length - max} more`];
}

// GET /api/cron/rebooking-nudge
// Daily cron: users whose last booking was 28+ days ago get a nudge email.
export async function GET(request: NextRequest) {
  const cronSecret = getServerEnv().CRON_SECRET;
  if (!cronSecret) return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 503 });
  const authHeader = request.headers.get("authorization");
  if (!(await verifyCronSecret(authHeader, cronSecret))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return withCronRun("rebooking-nudge", async () => {
  const admin = createAdminSupabaseClient();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 28);
  const cutoffStr = cutoff.toISOString();

  // Find users whose most recent completed booking ended 28+ days ago
  // and who haven't received a nudge in the last 28 days.
  // Phantom-RPC fix (typed-DB sprint): "get_rebooking_candidates" does not exist in the
  // live schema (confirmed against lib/database.types.ts's Functions list), so the RPC
  // branch this used to try always errored server-side and fell through to this manual
  // query every single run. Going straight to the manual query is the same runtime
  // behavior this route already had on every invocation, just without the dead RPC hop.
  // Newest first, so the first row seen per user below is their most recent booking even when the
  // bound cuts the older ones off (a cut user is just skipped this run, never double-nudged).
  const errorMsgs: string[] = [];
  const candidates = await readAllPages(
    (from, to) => admin
      .from("bookings")
      .select("user_id, salon_id, starts_at, services(name_de, name_en, name_fr, name_it), salons(name)")
      .eq("status", "completed")
      .lt("starts_at", cutoffStr)
      .order("starts_at", { ascending: false })
      .order("id")
      .range(from, to),
    { pageSize: BOOKING_PAGE_SIZE, maxPages: BOOKING_MAX_PAGES },
  );
  const data = candidates.rows;
  if (candidates.truncated) errorMsgs.push(`candidate read hit the page bound (${data.length} bookings), later users wait for a later run`);

  // Deduplicate by user_id (keep most recent booking per user)
  const seen = new Set<string>();
  const users = (data ?? []).filter((b: any) => {
    // Guest bookings have user_id null; a null in the .in("user_id", ...) lists below fails the whole run.
    if (!b.user_id || seen.has(b.user_id)) return false;
    seen.add(b.user_id);
    return true;
  });

  const candidateList = users ?? [];
  const userIds = Array.from(new Set(candidateList.map((b: any) => b.user_id)));

  // RING 3a: batch the 3 previously per-candidate reads (preference check,
  // sent-once guard, email+locale lookup) into ONE IN-list query each,
  // instead of one query per candidate.
  type Pref = { user_id: string; deals_enabled: boolean | null; rebooking_enabled: boolean | null };
  const prefRows: Pref[] = [];
  const nudgedRows: { user_id: string }[] = [];
  const profileRows: { id: string; email: string | null; locale: string | null }[] = [];
  const activeRows: { user_id: string | null }[] = [];
  let lookupError: string | null = candidates.error;
  for (let i = 0; i < userIds.length && !lookupError; i += IN_CHUNK) {
    const ids = userIds.slice(i, i + IN_CHUNK);
    const [prefs, nudged, profiles, active] = await Promise.all([
      admin.from("notification_preferences").select("user_id, deals_enabled, rebooking_enabled").in("user_id", ids),
      admin.from("notifications").select("user_id").eq("type", "rebooking_nudge").gte("created_at", cutoffStr).in("user_id", ids),
      admin.from("profiles").select("id, email, locale").in("id", ids),
      // A recent visit or an upcoming booking means the customer is not lapsed, whatever older
      // completed bookings they also have (the candidate read above only sees the old ones).
      // Paged so the row cap can't silently drop an active customer; a hit bound is a read failure.
      readAllPages<{ user_id: string | null }>(
        (from, to) => admin.from("bookings").select("user_id").in("user_id", ids).gte("starts_at", cutoffStr)
          .in("status", ["pending", "pending_approval", "confirmed", "completed"]).order("id").range(from, to),
        { pageSize: 1000, maxPages: 5 },
      ),
    ]);
    lookupError = prefs.error?.message ?? nudged.error?.message ?? profiles.error?.message ?? active.error
      ?? (active.truncated ? "recent-booking read hit its page bound" : null);
    prefRows.push(...(prefs.data ?? []));
    nudgedRows.push(...(nudged.data ?? []));
    profileRows.push(...(profiles.data ?? []));
    activeRows.push(...active.rows);
  }
  // The sent-once guard is `nudgedRows` (and `activeRows` the recent-booking guard): if any read behind
  // them failed, an empty set would nudge everyone, so send nothing and go red instead.
  if (lookupError) {
    console.error("[cron/rebooking-nudge] read failed, sending nothing:", lookupError);
    return { sent: 0, errors: capErrors([`read failed, nothing sent: ${lookupError}`, ...errorMsgs]), processed: 0 };
  }

  const prefsByUser = new Map(
    (prefRows ?? []).map((p) => [p.user_id, { deals: p.deals_enabled, rebooking: p.rebooking_enabled }])
  );
  const alreadyNudgedUsers = new Set((nudgedRows ?? []).map((r) => r.user_id));
  const activeUsers = new Set(activeRows.map((r) => r.user_id));
  const profileByUser = new Map((profileRows ?? []).map((p) => [p.id, p]));

  type Task = { userId: string; salonId: string | null; daysSince: number; payload: EmailPayload };
  const tasks: Task[] = [];

  for (const booking of candidateList) {
    const userId = (booking as any).user_id;
    // seo-comms-11 (defect-2 fix, 2026-09-04): this nudge isn't tied to a booking the
    // user just made, so it's marketing, same class as welcome-series day3/day7, and the
    // customer has exactly one visible switch for that: notification_preferences.deals_enabled.
    // rebooking_enabled stays as a second, OFF-only gate (no screen sets it to true today,
    // so it can only suppress a send, never cause one that deals_enabled alone wouldn't).
    const prefs = prefsByUser.get(userId);
    if (prefs?.deals !== true || prefs?.rebooking === false) continue;
    if (alreadyNudgedUsers.has(userId)) continue;
    if (activeUsers.has(userId)) continue;

    const profile = profileByUser.get(userId);
    const email = profile?.email;
    if (!email) continue;

    const locale: EmailLocale = (profile?.locale as EmailLocale) ?? "de";
    const daysSince = Math.floor(
      (Date.now() - new Date((booking as any).starts_at).getTime()) / (1000 * 60 * 60 * 24)
    );

    tasks.push({
      userId,
      salonId: (booking as any).salon_id ?? null,
      daysSince,
      payload: rebookingNudge(
        email,
        {
          service: localizedField((booking as any).services, "name", locale) || "Service",
          salon: (booking as any).salons?.name ?? "Salon",
          daysSince,
        },
        locale
      ),
    });
  }

  // Concurrency-capped sends (cap 5): one recipient's failure never blocks the rest,
  // never one unbounded Promise.all over emails, never fully serial.
  const sendResults = await runWithConcurrency(tasks, 5, async (task) => {
    await sendEmail(task.payload);
    return task;
  });

  let sent = 0;
  const notifRows: { user_id: string; type: string; title: string; body: string; data: { salon_id: string | null; days_since: number } }[] = [];

  sendResults.forEach((res, i) => {
    const task = tasks[i];
    if (res.status === "fulfilled") {
      sent++;
      notifRows.push({
        user_id: task.userId,
        type: "rebooking_nudge",
        title: "Rebooking nudge sent",
        body: `Nudge email sent, ${task.daysSince} days since last visit`,
        data: { salon_id: task.salonId, days_since: task.daysSince },
      });
    } else {
      const msg = res.reason instanceof Error ? res.reason.message : String(res.reason);
      errorMsgs.push(`user ${task.userId}: ${msg}`);
      console.error(`[cron/rebooking-nudge] send failed for user ${task.userId}:`, res.reason);
    }
  });

  // Record the sends so the guard above can suppress a repeat within the cutoff window.
  if (notifRows.length > 0) {
    const { error: insErr } = await admin.from("notifications").insert(notifRows);
    if (insErr) {
      // Without these rows tomorrow's run would nudge the same users again.
      console.error("[cron/rebooking-nudge] notifications insert failed:", insErr.message);
      errorMsgs.push(`notifications insert failed (sent-once guard not recorded): ${insErr.message}`);
    }
  }

  return { sent, errors: capErrors(errorMsgs), processed: sent };
  });
}
