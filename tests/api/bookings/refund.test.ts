// tests/api/bookings/refund.test.ts
//
// POST /api/bookings/[id]/refund (salon-triggered manual refund). Drives the REAL route; auth,
// ban check, rate limiter, issueRefund and notifications are mocked so the tests assert whether
// the money chokepoint is reached at all. No DB, no network.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

const BOOKING_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";

vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: vi.fn(() => Promise.resolve(null)), paymentLimiter: {} }));
vi.mock("@/lib/feature-flags", () => ({ checkUserBanned: vi.fn(() => Promise.resolve(null)) }));
vi.mock("@/lib/error-report", () => ({ reportError: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/bookings/notify-refund", () => ({ notifyRefundProcessed: vi.fn(() => Promise.resolve()) }));

const issueRefund = vi.fn();
vi.mock("@/lib/bookings/issue-refund", () => ({
  issueRefund: (...a: unknown[]) => issueRefund(...a),
  RefundError: class RefundError extends Error {},
}));

let booking: { id: string; salon_id: string; status: string | null; salons: { owner_id: string } } | null;
vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: () =>
    Promise.resolve({
      auth: { getUser: () => Promise.resolve({ data: { user: { id: USER_ID } } }) },
      from: () => makeQueryBuilder({ data: booking, error: null }),
    }),
  createAdminSupabaseClient: () => ({}),
}));

async function post() {
  const { POST } = await import("@/app/api/bookings/[id]/refund/route");
  const res = await POST(
    new NextRequest("http://localhost/api/bookings/x/refund", { method: "POST", body: JSON.stringify({ amount: 1000, reason: "service issue" }) }),
    { params: Promise.resolve({ id: BOOKING_ID }) },
  );
  return { status: res.status, json: await res.json() };
}

beforeEach(() => {
  booking = { id: BOOKING_ID, salon_id: "s1", status: "completed", salons: { owner_id: USER_ID } };
  issueRefund.mockReset();
  issueRefund.mockResolvedValue({ refundId: "re_1", totalRefundedCents: 1000, paymentStatus: "partially_refunded" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/bookings/[id]/refund", () => {
  it("a caller who does not own the salon gets 403 and no refund is attempted", async () => {
    booking!.salons.owner_id = "someone-else";
    const r = await post();
    expect(r.status).toBe(403);
    expect(issueRefund).not.toHaveBeenCalled();
  });

  it.each(["pending", "no_show", "pending_approval", null])("booking status %s is refused with 400 before issueRefund", async (status) => {
    booking!.status = status;
    const r = await post();
    expect(r.status).toBe(400);
    expect(issueRefund).not.toHaveBeenCalled();
  });

  it("an unknown booking is 404", async () => {
    booking = null;
    expect((await post()).status).toBe(404);
    expect(issueRefund).not.toHaveBeenCalled();
  });

  it.each(["completed", "confirmed", "cancelled"])("contrast: the owner of a %s booking reaches issueRefund with Rappen amount and salon actor", async (status) => {
    booking!.status = status;
    const r = await post();
    expect(r.status).toBe(200);
    expect(issueRefund).toHaveBeenCalledTimes(1);
    expect(issueRefund.mock.calls[0][0]).toMatchObject({ source: "booking", id: BOOKING_ID, amountCents: 1000, actor: "salon" });
    expect(r.json.data).toMatchObject({ refunded_amount: 1000, total_refunded: 1000 });
  });
});
