// exists-check: `npm run exists "card service price"` / min-price-service: the pick rule lives in
// lib/min-price-service.ts (pure, client-safe); this file is only its server-side data half
// (bookings + staff_services), kept apart so client bundles importing nameForLocale never pull in
// the Supabase server client.

import { createAdminSupabaseClient } from "@/lib/supabase";
import {
  pickCardService,
  resolveCardPrice,
  type PricedServiceRow,
  type ServiceNameLocale,
} from "@/lib/min-price-service";

/** What a salon card advertises: ONE named service and its price. */
export interface CardServicePrice {
  serviceId: string;
  price: number;
  /** True when a staff price_override differs from the list price: render "from", not exact. */
  varies: boolean;
  names: Record<ServiceNameLocale, string | null>;
}

const SALON_CHUNK = 40;
const PAGE = 1000;
// PostgREST caps a response at 1000 rows, so counts are read page by page. 10 pages per chunk is
// the bound; beyond it the counts are partial and we log. The scalable fix is a GROUP BY RPC.
const MAX_PAGES = 10;

/** Non-cancelled bookings per service for the given salons, in bounded bulk queries. Bookings are
 *  RLS-private, so this reads with the admin client and returns counts only, never rows. */
async function bookingCountsByService(salonIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (salonIds.length === 0) return counts;
  let admin: ReturnType<typeof createAdminSupabaseClient>;
  try {
    admin = createAdminSupabaseClient();
  } catch (e) {
    console.error("[card-service-price] admin client unavailable, using sort_order fallback:", (e as Error).message);
    return counts;
  }
  for (let i = 0; i < salonIds.length; i += SALON_CHUNK) {
    const chunk = salonIds.slice(i, i + SALON_CHUNK);
    for (let page = 0; page < MAX_PAGES; page++) {
      const { data, error } = await admin
        .from("bookings")
        .select("service_id")
        .in("salon_id", chunk)
        .not("service_id", "is", null)
        .neq("status", "cancelled")
        .order("id")
        .range(page * PAGE, page * PAGE + PAGE - 1);
      if (error) {
        console.error("[card-service-price] booking counts failed:", error.message);
        break;
      }
      for (const row of data ?? []) {
        const id = row.service_id as string;
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
      if ((data?.length ?? 0) < PAGE) break;
      if (page === MAX_PAGES - 1) console.warn("[card-service-price] booking counts truncated for", chunk.length, "salons");
    }
  }
  return counts;
}

/** staff_services.price_override values per service id (public-read table). Null when any read
 *  failed: the caller then cannot prove the price is exact. */
async function overridesByService(serviceIds: string[]): Promise<Map<string, number[]> | null> {
  const out = new Map<string, number[]>();
  if (serviceIds.length === 0) return out;
  const admin = createAdminSupabaseClient();
  for (let i = 0; i < serviceIds.length; i += 100) {
    const { data, error } = await admin
      .from("staff_services")
      .select("service_id, price_override")
      .in("service_id", serviceIds.slice(i, i + 100))
      .not("price_override", "is", null);
    if (error) {
      console.error("[card-service-price] staff_services overrides failed:", error.message);
      return null;
    }
    for (const r of data ?? []) {
      const list = out.get(r.service_id as string) ?? [];
      list.push(r.price_override as number);
      out.set(r.service_id as string, list);
    }
  }
  return out;
}

/**
 * Per salon: its card service + price. Bulk: one booking-count pass and one staff_services pass
 * for all salons together, never a query per salon. A salon with no eligible service is absent.
 * `rowsBySalon` holds each salon's services rows (columns: MIN_PRICE_SERVICE_COLUMNS).
 */
export async function resolveCardServices(
  rowsBySalon: ReadonlyMap<string, readonly PricedServiceRow[]>,
): Promise<Map<string, CardServicePrice>> {
  const result = new Map<string, CardServicePrice>();
  if (rowsBySalon.size === 0) return result;
  const counts = await bookingCountsByService([...rowsBySalon.keys()]);
  const picks = new Map<string, NonNullable<ReturnType<typeof pickCardService>>>();
  for (const [salonId, rows] of rowsBySalon) {
    const pick = pickCardService(rows, counts);
    if (pick) picks.set(salonId, pick);
  }
  let overrides: Map<string, number[]> | null = null;
  try {
    overrides = await overridesByService([...picks.values()].map((p) => p.serviceId));
  } catch (e) {
    console.error("[card-service-price] overrides unavailable:", (e as Error).message);
  }
  for (const [salonId, pick] of picks) {
    // Overrides unreadable: the price cannot be shown as exact, so it is flagged as varying (PBV).
    const { price, varies } = overrides
      ? resolveCardPrice(pick, overrides.get(pick.serviceId) ?? [])
      : { price: pick.basePrice, varies: true };
    result.set(salonId, { serviceId: pick.serviceId, price, varies, names: pick.names });
  }
  return result;
}
