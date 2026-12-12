import { apiError } from "@/lib/api-error";
import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient, createServerSupabaseClient } from "@/lib/supabase";
import { applyRateLimit, generalLimiter, getClientIp } from "@/lib/ratelimit";
import { availableStarts } from "@/lib/slots/available-starts";
import { zurichHhmm } from "@/lib/time/zurich";

export async function GET(req: NextRequest) {
  const limited = await applyRateLimit(generalLimiter, { ip: getClientIp(req) });
  if (limited) return limited;
  try {
    const admin = createAdminSupabaseClient();
    const day = req.nextUrl.searchParams.get("date");
    const result = day && await availableStarts(admin, req.nextUrl.searchParams, day);
    if (!result) return apiError({ error: "Invalid selection", code: "VALIDATION_ERROR" }, { status: 400 });
    const label = (iso: string) => zurichHhmm(new Date(iso));
    const starts = [...new Set(result.starts.map((start) => new Date(start).toISOString()))].sort();
    const mine = new Set<number>();
    const client = await createServerSupabaseClient();
    const { data: { user } } = await client.auth.getUser();
    if (user) {
      const { data, error } = await admin.from("bookings").select("starts_at")
        .eq("salon_id", result.salonId).eq("user_id", user.id)
        .in("status", ["pending", "confirmed"])
        .gte("starts_at", result.from).lt("starts_at", result.to);
      if (error) throw error;
      for (const row of data ?? []) mine.add(Date.parse(row.starts_at));
    }
    return NextResponse.json({ slots: starts.map(startsAt => ({ time: label(startsAt), startsAt, isAvailable: !mine.has(Date.parse(startsAt)) })) });
  } catch (error) {
    console.error("[availability/time-slots] lookup failed", error);
    return apiError({ error: "Could not load availability", code: "INTERNAL_ERROR" }, { status: 500 });
  }
}
