// GET /api/bookings/[id]/status: session or guest cookie may poll; the response holds only the two state fields.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const ID = "11111111-1111-4111-8111-111111111111";
const resolve = vi.fn();
const { STATUS_LIMITER } = vi.hoisted(() => ({ STATUS_LIMITER: { name: "status" } }));
const rateLimit = vi.fn(async (_l?: unknown): Promise<NextResponse | null> => null);
vi.mock("@/lib/bookings/authorize", () => ({ resolveBookingActor: (...a: unknown[]) => resolve(...a) }));
vi.mock("@/lib/ratelimit", () => ({ generalLimiter: {}, bookingStatusLimiter: STATUS_LIMITER, getClientIp: () => "1.2.3.4", applyRateLimit: (l: unknown) => rateLimit(l) }));

import { GET } from "@/app/api/bookings/[id]/status/route";

const row = {
  id: ID, status: "pending", payment_status: "pending", user_id: null, guest_email: "g@x.ch",
  guest_phone: "+41790000000", access_token_hash: "h", payment_intent_id: "pi_1", price_paid: 80,
};
const get = (id = ID) => GET(new NextRequest(`http://x/api/bookings/${id}/status`), { params: Promise.resolve({ id }) });

describe("GET /api/bookings/[id]/status", () => {
  beforeEach(() => { resolve.mockReset(); rateLimit.mockReset(); rateLimit.mockResolvedValue(null); });

  it.each(["guest", "customer", "salon", "admin"])("%s gets only status and payment_status", async (actor) => {
    resolve.mockResolvedValue({ actor, booking: row, userId: actor === "guest" ? null : "u1" });
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "pending", payment_status: "pending" });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("returns the same 404 for no actor, an unknown id and a malformed id", async () => {
    resolve.mockResolvedValue({ actor: null, booking: row, userId: null });
    const a = await get();
    resolve.mockResolvedValue({ actor: null, booking: null, userId: null });
    const b = await get();
    const c = await get("not-a-uuid");
    for (const r of [a, b, c]) {
      expect(r.status).toBe(404);
      expect(await r.json()).toEqual({ error: "Not found" });
    }
    expect(resolve).toHaveBeenCalledTimes(2); // malformed id never reaches the resolver
  });

  it("rate limits before resolving", async () => {
    rateLimit.mockResolvedValue(NextResponse.json({}, { status: 429 }));
    expect((await get()).status).toBe(429);
    expect(resolve).not.toHaveBeenCalled();
  });

  it("polls draw from their own limiter, not the shared generalLimiter", async () => {
    resolve.mockResolvedValue({ actor: "guest", booking: row, userId: null });
    await get();
    expect(rateLimit).toHaveBeenCalledWith(STATUS_LIMITER);
  });
});
