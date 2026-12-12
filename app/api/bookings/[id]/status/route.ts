export const dynamic = "force-dynamic";
export const runtime = "nodejs";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { resolveBookingActor } from "@/lib/bookings/authorize";
import { applyRateLimit, bookingStatusLimiter, getClientIp } from "@/lib/ratelimit";

const privateHeaders = { "Cache-Control": "private, no-store" };
const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404, headers: privateHeaders });

// GET /api/bookings/[id]/status → { status, payment_status }
// Polling read for the confirmation page after a 3-D Secure redirect. Authorizes through
// resolveBookingActor, so a session OR the guest booking cookie works (the full GET
// /api/bookings/[id] requires a session). Returns only the two state fields; every
// unauthorized, unknown or malformed id gets the same 404 (no enumeration).
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await applyRateLimit(bookingStatusLimiter, { ip: getClientIp(request) });
  if (limited) return limited;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return notFound();
  const { actor, booking } = await resolveBookingActor(request, id);
  if (!actor || !booking) return notFound();
  return NextResponse.json(
    { status: booking.status ?? null, payment_status: booking.payment_status ?? null },
    { headers: privateHeaders },
  );
}
