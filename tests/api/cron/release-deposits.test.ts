// tests/api/cron/release-deposits.test.ts
//
// GET /api/cron/release-deposits: stale pending bookings (> 72h) holding a PaymentIntent. The live PI
// status decides what happens to the money; the booking is only cancelled (and the slot freed) once the
// money is back with the customer. Drives the real route; auth, cron-run wrapper, alertAdmin, Stripe
// and Supabase are stubbed.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_name: string, fn: () => Promise<unknown>) => Response.json(await fn()),
}));
const alertAdmin = vi.fn(() => Promise.resolve());
vi.mock("@/lib/alert-admin", () => ({ alertAdmin: (...a: unknown[]) => (alertAdmin as any)(...a) }));

const retrieve = vi.fn();
const cancel = vi.fn();
const refundCreate = vi.fn();
vi.mock("@/lib/stripe", () => ({
  getStripe: () => ({ paymentIntents: { retrieve, cancel }, refunds: { create: refundCreate } }),
}));

type Row = { id: string; user_id: string | null; price_paid: number; salon_id: string; payment_intent_id: string | null };
let selected: Row[] = [];
let cancelResult: { data: unknown; error: { message: string } | null } = { data: [{ id: "b1" }], error: null };
let selectBuilder: any;
let bookingUpdates: { values: any; builder: any }[] = [];
let slotUpdates: { values: unknown; builder: any }[] = [];
let audits: any[] = [];

vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      if (table === "audit_log") {
        const b = makeQueryBuilder({ data: null, error: null });
        b.insert = vi.fn((v: unknown) => { audits.push(v); return b; });
        return b;
      }
      if (table === "availability_slots") {
        const b = makeQueryBuilder({ data: null, error: null });
        b.update = vi.fn((values: unknown) => { slotUpdates.push({ values, builder: b }); return b; });
        return b;
      }
      if (table !== "bookings") throw new Error(`unexpected table ${table}`);
      const b = makeQueryBuilder({ data: selected, error: null });
      b.update = vi.fn((values: unknown) => {
        const u = makeQueryBuilder(cancelResult);
        bookingUpdates.push({ values, builder: u });
        return u;
      });
      selectBuilder ??= b;
      return b;
    },
  }),
}));

const NOW = new Date("2026-11-20T12:00:00.000Z");
const row = (id = "b1", pi: string | null = "pi_1"): Row => ({ id, user_id: "u1", price_paid: 5000, salon_id: "s1", payment_intent_id: pi });

async function run() {
  const { GET } = await import("@/app/api/cron/release-deposits/route");
  const res = await GET(new NextRequest("http://localhost/api/cron/release-deposits", { headers: { authorization: "Bearer secret" } }));
  return res.json();
}
const cancelled = () => bookingUpdates.length > 0;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  selected = [row()]; cancelResult = { data: [{ id: "b1" }], error: null };
  selectBuilder = undefined; bookingUpdates = []; slotUpdates = []; audits = [];
  retrieve.mockReset(); cancel.mockReset(); cancel.mockResolvedValue({});
  refundCreate.mockReset(); refundCreate.mockResolvedValue({}); alertAdmin.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("GET /api/cron/release-deposits: selection", () => {
  it("selects pending bookings with a PI created more than 72h ago", async () => {
    retrieve.mockResolvedValue({ status: "canceled" });
    await run();
    expect(selectBuilder.eq).toHaveBeenCalledWith("status", "pending");
    expect(selectBuilder.not).toHaveBeenCalledWith("payment_intent_id", "is", null);
    expect(selectBuilder.lt).toHaveBeenCalledWith("created_at", new Date(NOW.getTime() - 72 * 3600 * 1000).toISOString());
  });
});

describe("GET /api/cron/release-deposits: PI branch table", () => {
  it("processing: skipped untouched (no refund, no cancel, booking stays), reported as deferred", async () => {
    retrieve.mockResolvedValue({ status: "processing" });
    const r = await run();
    expect(refundCreate).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(cancelled()).toBe(false);
    expect(r.released).toBe(0);
    expect(r.errors[0]).toContain("deferred");
  });

  it("succeeded (captured): refunds the PI, then cancels the booking, frees the slot and audits", async () => {
    retrieve.mockResolvedValue({ status: "succeeded", latest_charge: { refunded: false }, transfer_data: null });
    const r = await run();
    expect(refundCreate).toHaveBeenCalledExactlyOnceWith({ payment_intent: "pi_1" });
    expect(cancel).not.toHaveBeenCalled();
    expect(refundCreate.mock.invocationCallOrder[0]).toBeLessThan((bookingUpdates[0].builder.eq as any).mock.invocationCallOrder[0]);
    expect(bookingUpdates[0].values).toMatchObject({ status: "cancelled", cancellation_reason: "Deposit auto-released after 72h without confirmation" });
    expect(slotUpdates[0].values).toEqual({ status: "available", booked_by: null, booking_id: null });
    expect(slotUpdates[0].builder.eq).toHaveBeenCalledWith("booking_id", "b1");
    expect(audits[0]).toMatchObject({ action: "deposit_auto_released", target_id: "b1", metadata: { payment_intent: "pi_1", amount: 5000 } });
    expect(r).toMatchObject({ released: 1, errors: [] });
  });

  it("succeeded on a Connect charge: reverses the transfer and refunds the application fee", async () => {
    retrieve.mockResolvedValue({ status: "succeeded", latest_charge: null, transfer_data: { destination: "acct_1" }, application_fee_amount: 300 });
    await run();
    expect(refundCreate).toHaveBeenCalledWith({ payment_intent: "pi_1", reverse_transfer: true, refund_application_fee: true });
  });

  it("succeeded on a Connect charge with no fee: reverses the transfer but does not ask for a fee refund", async () => {
    retrieve.mockResolvedValue({ status: "succeeded", latest_charge: null, transfer_data: { destination: "acct_1" }, application_fee_amount: 0 });
    await run();
    expect(refundCreate).toHaveBeenCalledWith({ payment_intent: "pi_1", reverse_transfer: true });
  });

  it("succeeded but the charge is already refunded: no second refund, booking still released", async () => {
    retrieve.mockResolvedValue({ status: "succeeded", latest_charge: { refunded: true } });
    const r = await run();
    expect(refundCreate).not.toHaveBeenCalled();
    expect(r.released).toBe(1);
  });

  it("succeeded but the refund fails: the booking is NOT cancelled, the slot stays held, admin is alerted", async () => {
    retrieve.mockResolvedValue({ status: "succeeded", latest_charge: { refunded: false } });
    refundCreate.mockRejectedValue(new Error("insufficient platform balance"));
    const r = await run();
    expect(cancelled()).toBe(false);
    expect(slotUpdates).toHaveLength(0);
    expect(audits).toHaveLength(0);
    expect(alertAdmin).toHaveBeenCalledWith("release-deposits: refund failed", expect.objectContaining({ booking_id: "b1" }));
    expect(r.released).toBe(0);
    expect(r.errors[0]).toContain("refund failed");
  });

  it.each(["requires_capture", "requires_payment_method", "requires_confirmation", "requires_action"])(
    "%s: voids the uncaptured PI (no refund) and then cancels the booking",
    async (status) => {
      retrieve.mockResolvedValue({ status });
      const r = await run();
      expect(cancel).toHaveBeenCalledExactlyOnceWith("pi_1");
      expect(refundCreate).not.toHaveBeenCalled();
      expect(cancelled()).toBe(true);
      expect(r.released).toBe(1);
    }
  );

  it("canceled: already voided, nothing to do on Stripe, booking is released", async () => {
    retrieve.mockResolvedValue({ status: "canceled" });
    const r = await run();
    expect(cancel).not.toHaveBeenCalled();
    expect(refundCreate).not.toHaveBeenCalled();
    expect(cancelled()).toBe(true);
    expect(r.released).toBe(1);
  });

  it("void fails: the booking is NOT cancelled and admin is alerted (money must not stay held under a cancelled booking)", async () => {
    retrieve.mockResolvedValue({ status: "requires_capture" });
    cancel.mockRejectedValue(new Error("stripe down"));
    const r = await run();
    expect(cancelled()).toBe(false);
    expect(alertAdmin).toHaveBeenCalledWith("release-deposits: PI cancel failed", expect.objectContaining({ booking_id: "b1" }));
    expect(r.errors[0]).toContain("PI cancel failed");
  });

  it("retrieve fails: nothing is cancelled and the rest of the batch continues", async () => {
    selected = [row("b1", "pi_1"), row("b2", "pi_2")];
    retrieve.mockRejectedValueOnce(new Error("no such payment_intent")).mockResolvedValueOnce({ status: "canceled" });
    cancelResult = { data: [{ id: "b2" }], error: null };
    const r = await run();
    expect(bookingUpdates).toHaveLength(1);
    expect(bookingUpdates[0].builder.eq).toHaveBeenCalledWith("id", "b2");
    expect(r.released).toBe(1);
    expect(r.errors[0]).toContain("b1");
  });
});

describe("GET /api/cron/release-deposits: cancel compare-and-set", () => {
  it("cancels only a row that is still pending with a PI", async () => {
    retrieve.mockResolvedValue({ status: "canceled" });
    await run();
    const u = bookingUpdates[0].builder;
    expect(u.eq).toHaveBeenCalledWith("id", "b1");
    expect(u.eq).toHaveBeenCalledWith("status", "pending");
    expect(u.not).toHaveBeenCalledWith("payment_intent_id", "is", null);
  });

  it("a row that advanced meanwhile (0 rows matched) is not counted and its slot/audit are untouched", async () => {
    retrieve.mockResolvedValue({ status: "canceled" });
    cancelResult = { data: [], error: null };
    const r = await run();
    expect(slotUpdates).toHaveLength(0);
    expect(audits).toHaveLength(0);
    expect(r.released).toBe(0);
  });

  it("a DB error on the cancel update is reported, not counted as released", async () => {
    retrieve.mockResolvedValue({ status: "canceled" });
    cancelResult = { data: null, error: { message: "db down" } };
    const r = await run();
    expect(r.released).toBe(0);
    expect(r.errors).toHaveLength(1);
    expect(audits).toHaveLength(0);
  });
});
