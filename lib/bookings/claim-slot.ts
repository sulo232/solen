import type { SupabaseClient, PostgrestError } from "@supabase/supabase-js";

export type ExpectedSlot = {
  salon_id: string;
  service_id: string;
  staff_member_id: string | null;
  starts_at: string;
  ends_at: string;
  price_override: number | null;
};

/**
 * Compare-and-swap claim of an availability slot. THE single place the CAS pattern lives, so
 * every booking-write path (create, reschedule, express-rebook, recurring) stays consistent.
 *
 * Flips a slot to 'booked' ONLY if it is still 'available'. This is the atomic guard against
 * two concurrent requests booking the same slot: the `prevent_double_booking` GIST constraint
 * only rejects two DIFFERENT overlapping slots for a staff member, and there is no unique
 * constraint on bookings.slot_id, so the same slot_id could otherwise be claimed twice.
 *
 * MUST be called with a SERVICE-ROLE client. availability_slots UPDATE is owner-only under RLS
 * (`slots_manage_owner`), so a booking customer's own session client silently matches 0 rows on
 * this write, which would make every claim look like a lost race. (Council 2026-07-07.)
 *
 * @param admin   service-role client (createAdminSupabaseClient()).
 * @param slotId  availability_slots.id to claim.
 * @param fields  extra columns to set alongside status:'booked' (e.g. booking_id, booked_by,
 *                and ends_at for a widened bundle window). `status` is set by this helper.
 * @returns claimed=true if THIS call won the slot; error carries any Postgrest error (e.g. a
 *          23P01 GIST exclusion from a widened bundle window) for the caller to branch on.
 */
export async function claimSlot(
  admin: SupabaseClient,
  slotId: string,
  fields: Record<string, unknown> = {},
  expected?: ExpectedSlot,
): Promise<{ claimed: boolean; error: PostgrestError | null }> {
  let query = admin
    .from("availability_slots")
    .update({ status: "booked", ...fields })
    .eq("id", slotId)
    .eq("status", "available");
  if (expected) {
    query = query.eq("salon_id", expected.salon_id).eq("service_id", expected.service_id)
      .eq("starts_at", expected.starts_at).eq("ends_at", expected.ends_at);
    query = expected.staff_member_id === null ? query.is("staff_member_id", null) : query.eq("staff_member_id", expected.staff_member_id);
    query = expected.price_override === null ? query.is("price_override", null) : query.eq("price_override", expected.price_override);
  }
  const { data, error } = await query.select("id");
  return { claimed: data?.length === 1 && data[0].id === slotId, error };
}
