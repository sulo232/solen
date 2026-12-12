// tests/api/admin/booking-dispute-action.test.ts
//
// POST /api/admin/booking-disputes/[id]/action. Drives the REAL route and the REAL issueRefund
// chokepoint against a small stateful booking row, so "no second refund" is measured on the number
// of Stripe refunds.create calls and on the booking's refunded_amount. Supabase (table-aware stub),
// Stripe, rate limiter, audit, notifications and the case timeline are mocked. No DB, no network.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

const DISPUTE_ID = "11111111-1111-4111-8111-111111111111";
const BOOKING_ID = "22222222-2222-4222-8222-222222222222";
const ADMIN_ID = "33333333-3333-4333-8333-333333333333";

vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: vi.fn(() => Promise.resolve(null)), adminLimiter: {} }));
vi.mock("@/lib/audit", () => ({ logAuditEvent: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/env", () => ({ getServerEnv: () => ({}) }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/error-report", () => ({ reportError: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/alert-admin", () => ({ alertAdmin: vi.fn() }));
vi.mock("@/lib/bookings/notify-refund", () => ({ notifyRefundProcessed: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/bookings/dispute-engine", () => ({ writeCaseEvent: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/bookings/refund-config", () => ({
  getRefundConfig: () => Promise.resolve({ refundApplicationFeeDefault: false }),
}));

const refundsCreate = vi.fn();
vi.mock("@/lib/stripe", () => ({ getStripe: () => ({ refunds: { create: refundsCreate } }) }));

type Result = { data: unknown; error: { message: string; code?: string } | null };
let role: string | null = "admin";
let signedIn = true;
let dispute: { status: string; booking_id: string } | null;
let booking: { id: string; payment_intent_id: string; paid_amount: number; refunded_amount: number; payment_status: string };
let closeResult: Result;
let disputeUpdates: Record<string, unknown>[];
let caseEvents: unknown[];
let adminTouched = false;
let bookingsFromCalls = 0;

vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: () =>
    Promise.resolve({
      auth: { getUser: () => Promise.resolve({ data: { user: signedIn ? { id: ADMIN_ID } : null } }) },
      from: () => makeQueryBuilder({ data: role ? { role } : null, error: null }),
    }),
  createAdminSupabaseClient: () => {
    adminTouched = true;
    return {
      rpc: () => Promise.resolve({ data: null, error: null }),
      from: (table: string) => {
        if (table === "booking_disputes") {
          const b = makeQueryBuilder({ data: dispute ? { id: DISPUTE_ID, reporter_id: "r", reported_id: "s", direction: "x", ...dispute } : null, error: null });
          b.update = vi.fn((values: Record<string, unknown>) => {
            disputeUpdates.push(values);
            return makeQueryBuilder(closeResult as any);
          });
          return b;
        }
        if (table === "case_events") {
          const b = makeQueryBuilder({ data: null, error: null });
          b.insert = vi.fn((v: unknown) => { caseEvents.push(v); return Promise.resolve({ data: null, error: null }); });
          return b;
        }
        if (table === "bookings") {
          bookingsFromCalls++;
          // select: current snapshot. update: compare-and-set on refunded_amount, like Postgres.
          const b = makeQueryBuilder({ data: { ...booking, salons: { stripe_account_id: null } }, error: null });
          b.update = vi.fn((values: Record<string, unknown>) => {
            const conds: Record<string, unknown> = {};
            const run = () => {
              const hit = Object.entries(conds).every(([k, v]) => (booking as any)[k] === v);
              if (hit) Object.assign(booking, values);
              return Promise.resolve({ data: hit ? { id: BOOKING_ID } : null, error: null });
            };
            const u: any = {
              eq: (k: string, v: unknown) => { conds[k] = v; return u; },
              select: () => u,
              maybeSingle: run,
              then: (f: any, r: any) => run().then(f, r),
            };
            return u;
          });
          return b;
        }
        throw new Error(`unexpected table ${table}`);
      },
    };
  },
}));

async function post(body: Record<string, unknown>) {
  const { POST } = await import("@/app/api/admin/booking-disputes/[id]/action/route");
  const res = await POST(
    new NextRequest("http://localhost/api/admin/booking-disputes/x/action", {
      method: "POST",
      body: JSON.stringify({ dispute_id: DISPUTE_ID, ...body }),
    }),
    { params: Promise.resolve({ id: DISPUTE_ID }) },
  );
  return { status: res.status, json: await res.json() };
}

beforeEach(() => {
  role = "admin"; signedIn = true;
  dispute = { status: "open", booking_id: BOOKING_ID };
  booking = { id: BOOKING_ID, payment_intent_id: "pi_1", paid_amount: 5000, refunded_amount: 0, payment_status: "paid" };
  closeResult = { data: { id: DISPUTE_ID }, error: null };
  disputeUpdates = []; caseEvents = []; adminTouched = false; bookingsFromCalls = 0;
  refundsCreate.mockReset(); refundsCreate.mockResolvedValue({ id: "re_1" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("auth", () => {
  it("a non-admin gets 403 before the dispute is read or any money moves", async () => {
    role = "customer";
    const r = await post({ action: "refund" });
    expect(r.status).toBe(403);
    expect(adminTouched).toBe(false);
    expect(refundsCreate).not.toHaveBeenCalled();
  });

  it("an anonymous caller gets 401", async () => {
    signedIn = false;
    expect((await post({ action: "refund" })).status).toBe(401);
    expect(refundsCreate).not.toHaveBeenCalled();
  });
});

describe("refund action: status guard", () => {
  it.each(["admin_approved", "admin_rejected", "refunded", "charged", "void", "closed", "escalated"])(
    "refund on a %s dispute is refused with 409 before any booking read or Stripe call",
    async (status) => {
      dispute = { status, booking_id: BOOKING_ID };
      const r = await post({ action: "refund", refund_amount: 1000 });
      expect(r.status).toBe(409);
      expect(r.json.status).toBe(status);
      expect(refundsCreate).not.toHaveBeenCalled();
      expect(bookingsFromCalls).toBe(0);
      expect(disputeUpdates).toHaveLength(0);
    },
  );

  it("contrast: an open dispute is refunded, the booking is claimed, and the dispute is closed as refunded", async () => {
    const r = await post({ action: "refund", refund_amount: 1000 });
    expect(r.status).toBe(200);
    expect(refundsCreate).toHaveBeenCalledTimes(1);
    expect(refundsCreate.mock.calls[0][0]).toMatchObject({ payment_intent: "pi_1", amount: 1000 });
    expect(booking).toMatchObject({ refunded_amount: 1000, payment_status: "partially_refunded" });
    expect(disputeUpdates).toEqual([expect.objectContaining({ status: "refunded", resolved_by: ADMIN_ID })]);
  });
});

describe("refund action: omitted refund_amount", () => {
  it("defaults to the full remaining paid - refunded (Rappen)", async () => {
    booking.refunded_amount = 1500;
    expect((await post({ action: "refund" })).status).toBe(200);
    expect(refundsCreate.mock.calls[0][0]).toMatchObject({ amount: 3500 });
    expect(booking).toMatchObject({ refunded_amount: 5000, payment_status: "refunded" });
  });

  it("on a fully refunded booking surfaces INVALID_AMOUNT (400): no 500, no Stripe call, dispute not closed as refunded", async () => {
    booking.refunded_amount = 5000; booking.payment_status = "refunded";
    const r = await post({ action: "refund" });
    expect(r.status).toBe(400);
    expect(r.json.code).toBe("INVALID_AMOUNT");
    expect(refundsCreate).not.toHaveBeenCalled();
    expect(disputeUpdates).toHaveLength(0);
    expect(caseEvents).toHaveLength(0);
  });
});

describe("refund action: Stripe refund succeeded but the dispute update did not land", () => {
  it.each([
    ["a DB error", { data: null, error: { message: "db down" } }],
    ["a lost compare-and-set", { data: null, error: null }],
  ] as [string, Result][])("%s: the booking stays refunded and a retry cannot refund twice", async (_n, result) => {
    closeResult = result;
    const first = await post({ action: "refund" });
    expect(first.status).toBe(200); // money moved; the lost close is logged, not rolled back
    expect(refundsCreate).toHaveBeenCalledTimes(1);
    expect(booking.refunded_amount).toBe(5000);

    // The dispute is still "open", so the guard does not stop the retry: the booking must.
    const retryDefault = await post({ action: "refund" });
    expect(retryDefault.status).toBe(400);
    expect(retryDefault.json.code).toBe("INVALID_AMOUNT");
    const retryExplicit = await post({ action: "refund", refund_amount: 5000 });
    expect(retryExplicit.status).toBe(400);
    expect(retryExplicit.json.code).toBe("EXCEEDS_REMAINING");

    expect(refundsCreate).toHaveBeenCalledTimes(1);
    expect(booking.refunded_amount).toBe(5000);
  });
});
