import type { TypedSupabaseClient } from "@/lib/supabase";

export type StaffRating = { average_rating: number; review_count: number };

/**
 * Per-stylist rating summary computed from `reviews`, counting only visible reviews written for
 * the stylist's OWN salon. The old staff_ratings_view grouped by staff_member_id alone, so a
 * review of another salon that named this stylist counted toward their rating. Stylists with no
 * counted review are absent from the map. `error` set means no summary is available.
 * shortcut: one request, so a salon with more matching reviews than PostgREST's max-rows cap gets
 * an error (no rating shown); move to a salon-scoped SQL view if that ever happens.
 */
export async function loadStaffRatings(
  db: Pick<TypedSupabaseClient, "from">,
  salonId: string,
  staffIds: string[],
): Promise<{ ratings: Map<string, StaffRating>; error: unknown }> {
  const ratings = new Map<string, StaffRating>();
  if (staffIds.length === 0) return { ratings, error: null };

  const { data, error, count } = await db
    .from("reviews")
    .select("staff_member_id, rating", { count: "exact" })
    .eq("salon_id", salonId)
    .eq("is_hidden", false)
    .in("staff_member_id", staffIds);
  if (error) return { ratings, error };
  // PostgREST caps the rows of one response. A capped answer would give a silently wrong average,
  // so report it as an error and let the caller show no rating instead.
  if (count != null && count > (data?.length ?? 0)) return { ratings, error: new Error("staff ratings truncated by row cap") };

  const sums = new Map<string, { sum: number; count: number }>();
  for (const row of data ?? []) {
    if (!row.staff_member_id) continue;
    const s = sums.get(row.staff_member_id) ?? { sum: 0, count: 0 };
    s.sum += row.rating;
    s.count += 1;
    sums.set(row.staff_member_id, s);
  }
  for (const [id, { sum, count }] of sums) {
    ratings.set(id, { average_rating: Math.round((sum / count) * 100) / 100, review_count: count });
  }
  return { ratings, error: null };
}
