import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { applyRateLimit, generalLimiter, getClientIp } from "@/lib/ratelimit";
import { availableStarts } from "@/lib/slots/available-starts";
import { zurichYmd } from "@/lib/time/zurich";

export async function GET(req: NextRequest) {
  const limited = await applyRateLimit(generalLimiter, { ip: getClientIp(req) });
  if (limited) return limited;
  try {
    const result = await availableStarts(createAdminSupabaseClient(), req.nextUrl.searchParams);
    if (!result) return NextResponse.json({ error: "Invalid selection", code: "VALIDATION_ERROR" }, { status: 400 });
    const available = new Set(result.starts.map(iso => zurichYmd(new Date(iso))));
    return NextResponse.json({ unavailableDates: result.dates.filter(day => !available.has(day)) });
  } catch (error) {
    console.error("[availability/unavailable-dates] lookup failed", error);
    return NextResponse.json({ error: "Could not load availability", code: "INTERNAL_ERROR" }, { status: 500 });
  }
}
