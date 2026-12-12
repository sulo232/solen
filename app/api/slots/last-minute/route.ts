import { apiError } from "@/lib/api-error";
import { createServerSupabaseClient } from "@/lib/supabase";
import { NextRequest, NextResponse } from "next/server";
import { applyRateLimit, generalLimiter, getClientIp } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const rateLimited = await applyRateLimit(generalLimiter, { ip: getClientIp(request) });
    if (rateLimited) return rateLimited;

    const { searchParams } = new URL(request.url);
    const limitInput = searchParams.get("limit") ?? "20";
    const offsetInput = searchParams.get("offset") ?? "0";
    const limit = Number(limitInput);
    const offset = Number(offsetInput);
    if (!/^\d+$/.test(limitInput) || !/^\d+$/.test(offsetInput) ||
        !Number.isSafeInteger(limit) || limit < 1 || limit > 50 ||
        !Number.isSafeInteger(offset) || offset < 0 || offset > Number.MAX_SAFE_INTEGER - (limit - 1)) {
      return apiError({ error: "Invalid pagination parameters" }, { status: 400 });
    }

    const supabase = await createServerSupabaseClient();

    // Keyset pagination keeps the eligibility set complete even when the API's
    // configured row cap is lower than our requested page size.
    const eligibleIds: string[] = [];
    let afterId: string | undefined;
    while (true) {
      let query = supabase.from("salons").select("id")
        .eq("is_active", true)
        .eq("listed_on_marketplace", true)
        .eq("is_test", false)
        .gt("last_minute_discount_percent", 0)
        .order("id", { ascending: true })
        .limit(500);
      if (afterId) query = query.gt("id", afterId);
      const { data: salons, error: salonsError } = await query;
      if (salonsError) throw salonsError;
      if (!salons) throw new Error("Eligible salon query returned no data");
      if (!salons.length) break;
      eligibleIds.push(...salons.map((salon) => salon.id));
      afterId = salons[salons.length - 1].id;
    }
    if (!eligibleIds.length) return NextResponse.json({ items: [], total: 0 });

    // Query available slots that belong to salons with last-minute discounts
    const { data, error, count } = await supabase
      .from("availability_slots")
      .select(
        `id, salon_id, service_id, staff_member_id, starts_at, ends_at, status, price_override,
         salon:salons!inner(id, name, slug, cover_photo_url, average_rating, last_minute_discount_percent),
         service:services!inner(id, name_de, name_en, name_fr, name_it, category, duration_minutes, price),
         staff_member:staff_members(id, name, avatar_url)`,
        { count: "exact" }
      )
      .in("salon_id", eligibleIds)
      .eq("status", "available")
      .gt("starts_at", new Date().toISOString())
      .gt("salon.last_minute_discount_percent", 0)
      // Same visibility gate as the rest of search (lib/search/filter-availability.ts):
      // a hidden/test/unlisted salon must never surface a public deal.
      .eq("salon.is_active", true)
      .eq("salon.listed_on_marketplace", true)
      .eq("salon.is_test", false)
      .order("starts_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + (limit - 1));

    if (error) throw error;

    // Shape the data to match the LastMinuteSlot type
    const items = (data ?? []).map((slot: any) => {
      const discountPct = slot.salon?.last_minute_discount_percent ?? 0;
      const basePrice = slot.price_override ?? slot.service?.price ?? 0;
      const discountedPrice = Math.round(basePrice * (1 - discountPct / 100));
      return {
        ...slot,
        original_price: basePrice,
        discounted_price: discountedPrice,
      };
    });

    return NextResponse.json({ items, total: count ?? items.length });
  } catch (err) {
    console.error("GET /api/slots/last-minute error:", err);
    return apiError({ error: "Internal Server Error", items: [], total: 0 }, { status: 500 });
  }
}
