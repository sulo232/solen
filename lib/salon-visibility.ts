// exists-check: moved out of lib/salon-detail.ts unchanged (that module imports React components and
// next-intl, which an API route or cron should not bundle); salon-detail re-exports both.
import { createAdminSupabaseClient } from "@/lib/supabase";

/**
 * The single three-column visibility gate (security review, 2026-09-04): a salon is HIDDEN
 * from a public/customer caller when it's inactive, explicitly unlisted, or a test row.
 * `listed_on_marketplace` is checked with `=== false`, not a bare falsy check, so `null`
 * (not-yet-set on older rows) still counts as visible (the "IS NOT FALSE" contract
 * app/api/salon/retail/route.ts documents). Owner/admin callers bypass this at the call site,
 * not here (this helper only answers "is it hidden", not "can this viewer see it anyway").
 */
export function isSalonHidden(s: {
  is_active?: boolean | null;
  listed_on_marketplace?: boolean | null;
  is_test?: boolean | null;
}): boolean {
  return !s.is_active || s.listed_on_marketplace === false || s.is_test === true;
}

/**
 * The shared admin-role lookup behind every hidden-salon owner/admin bypass (security
 * review, 2026-09-04): one profiles.role read, reused by loadSalonDetailWithAccess below
 * plus the booking page and POST /api/bookings, instead of each call site running its own
 * copy of the same query. Only ever called for a signed-in user looking at a salon that
 * isn't theirs and isn't currently visible, so the hot public path never pays for it.
 *
 * A failed read answers false (not admin) by default, which is right for a request that just
 * shows a 404. A caller that would make a lasting decision on that false (the recurring cron
 * deactivating a series) passes `throwOnError` so the DB error is not mistaken for "not admin".
 */
export async function isViewerAdmin(userId: string, opts?: { throwOnError?: boolean }): Promise<boolean> {
  const { data: viewerProfile, error } = await createAdminSupabaseClient()
    .from("profiles").select("role").eq("id", userId).maybeSingle();
  if (error && opts?.throwOnError) throw new Error(`admin role read failed: ${error.message}`);
  return viewerProfile?.role === "admin";
}
