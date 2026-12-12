// lib/walkin/chair-slots.ts
//
// Reopens the online slots a walk-in's chair blocked (block_reason 'system'), and ONLY those.
//
// `availability_slots` has no column that names the queue entry which blocked a row (block_reason
// is a closed CHECK: manual | capacity | vacation | system), so "this entry's blocks" is
// reconstructed: the rows overlapping this entry's EXACT window [startedAt, startedAt + minutes),
// minus any row another in_chair entry of the same stylist still needs.
// shortcut: a 'system' block from another source (e.g. a deactivation) that already sat inside this
// exact window before the chair started is indistinguishable from ours and is reopened too. Exact
// fix: a nullable availability_slots.walkin_queue_id set when the chair blocks and matched here.

import type { SupabaseClient } from "@supabase/supabase-js";

const DEFAULT_MINUTES = 30;
const overlaps = (a: { from: number; to: number }, s: { starts_at: string; ends_at: string }) =>
  Date.parse(s.starts_at) < a.to && Date.parse(s.ends_at) > a.from;

export async function releaseChairSlots(
  admin: SupabaseClient,
  p: { salonId: string; staffId: string; entryId: string; startedAt: string; minutes: number },
): Promise<void> {
  // A deactivated stylist's future slots were closed with the same 'system' reason by the staff
  // route; they stay closed.
  const { data: staff } = await admin.from("staff_members").select("is_active").eq("id", p.staffId).maybeSingle();
  if (!staff?.is_active) return;

  const from = new Date(p.startedAt).getTime();
  const to = from + p.minutes * 60_000;
  const { data: slots } = await admin
    .from("availability_slots")
    .select("id, starts_at, ends_at")
    .eq("salon_id", p.salonId)
    .eq("staff_member_id", p.staffId)
    .eq("status", "blocked") // a booked slot is never matched
    .eq("block_reason", "system")
    .is("booking_id", null)
    .lt("starts_at", new Date(to).toISOString())
    .gt("ends_at", new Date(Math.max(from, Date.now())).toISOString());
  if (!slots?.length) return;

  // Another walk-in still in this stylist's chair keeps its own window blocked.
  const { data: others } = await admin
    .from("barber_walkin_queue")
    .select("started_at, service_id")
    .eq("salon_id", p.salonId)
    .eq("assigned_barber_id", p.staffId)
    .eq("status", "in_chair")
    .neq("id", p.entryId);
  const active = (others ?? []).filter((o) => o.started_at);
  const serviceIds = [...new Set(active.map((o) => o.service_id).filter(Boolean))] as string[];
  const { data: svcs } = serviceIds.length
    ? await admin.from("services").select("id, duration_minutes").in("id", serviceIds)
    : { data: [] as { id: string; duration_minutes: number | null }[] };
  const minutesOf = new Map((svcs ?? []).map((s) => [s.id, s.duration_minutes]));
  const held = active.map((o) => {
    const start = Date.parse(o.started_at as string);
    return { from: start, to: start + ((o.service_id && minutesOf.get(o.service_id)) || DEFAULT_MINUTES) * 60_000 };
  });

  const ids = slots.filter((s) => !held.some((w) => overlaps(w, s))).map((s) => s.id);
  if (!ids.length) return;
  const { error } = await admin
    .from("availability_slots")
    .update({ status: "available", block_reason: null })
    .in("id", ids)
    .eq("status", "blocked")
    .eq("block_reason", "system");
  if (error) console.error("[walkin-queue] could not release the chair's online slots:", error);
}
