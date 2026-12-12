// tests/api/cron/abandon-sweep.test.ts
//
// GET /api/cron/abandon-sweep: cancels online bookings left pending + unpaid for 30 minutes, but the
// live PaymentIntent status is the source of truth: a booking whose money moved (succeeded / processing /
// requires_capture) is never cancelled. Drives the real route; auth, cron-run wrapper, Stripe and
// Supabase are stubbed.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_name: string, fn: () => Promise<unknown>) => Response.json(await fn()),
}));

const retrieve = vi.fn();
const cancel = vi.fn();
vi.mock("@/lib/stripe", () => ({ getStripe: () => ({ paymentIntents: { retrieve, cancel } }) }));

type Row = { id: string; slot_id: string | null; payment_intent_id: string | null };
type Res = { data: unknown; error: { message: string } | null };
let selected: Row[] = [];
let selectError: { message: string } | null = null;
let cancelResult: Res = { data: [{ id: "b1" }], error: null };
let slotResult: Res = { data: null, error: null };
let promoRelease: Res = { data: null, error: null };
let selectBuilder: any;
let bookingUpdates: { values: any; builder: any }[] = [];
let slotUpdates: { values: unknown; builder: any }[] = [];
let rpcCalls: { fn: string; args: unknown }[] = [];

vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    rpc: (fn: string, args: unknown) => {
      rpcCalls.push({ fn, args });
      return Promise.resolve(promoRelease);
    },
    from: (table: string) => {
      if (table === "availability_slots") {
        const b = makeQueryBuilder(slotResult);
        b.update = vi.fn((values: unknown) => { slotUpdates.push({ values, builder: b }); return b; });
        return b;
      }
      if (table !== "bookings") throw new Error(`unexpected table ${table}`);
      const b = makeQueryBuilder({ data: selectError ? null : selected, error: selectError });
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
const row = (o: Partial<Row> = {}): Row => ({ id: "b1", slot_id: "slot1", payment_intent_id: "pi_1", ...o });

async function run() {
  const { GET } = await import("@/app/api/cron/abandon-sweep/route");
  const res = await GET(new NextRequest("http://localhost/api/cron/abandon-sweep", { headers: { authorization: "Bearer secret" } }));
  return res.json();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  selected = [row()]; selectError = null;
  cancelResult = { data: [{ id: "b1" }], error: null };
  slotResult = { data: null, error: null }; promoRelease = { data: null, error: null };
  selectBuilder = undefined; bookingUpdates = []; slotUpdates = []; rpcCalls = [];
  retrieve.mockReset(); cancel.mockReset(); cancel.mockResolvedValue({});
});
afterEach(() => vi.useRealTimers());

describe("GET /api/cron/abandon-sweep: selection", () => {
  it("selects only pending + payment_status none bookings created before exactly 30 minutes ago", async () => {
    selected = [];
    await run();
    expect(selectBuilder.eq).toHaveBeenCalledWith("status", "pending");
    expect(selectBuilder.eq).toHaveBeenCalledWith("payment_status", "none");
    expect(selectBuilder.lt).toHaveBeenCalledWith("created_at", new Date(NOW.getTime() - 30 * 60 * 1000).toISOString());
  });

  it("a failed query returns an error result and touches nothing", async () => {
    selectError = { message: "db down" };
    const r = await run();
    expect(r.error).toBe("Query failed");
    expect(retrieve).not.toHaveBeenCalled();
    expect(bookingUpdates).toHaveLength(0);
  });
});

describe("GET /api/cron/abandon-sweep: no PaymentIntent (tab closed before the pay step)", () => {
  it("cancels the booking, frees the slot, releases the promo use; Stripe is never called", async () => {
    selected = [row({ payment_intent_id: null })];
    const r = await run();
    expect(retrieve).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(bookingUpdates[0].values).toMatchObject({ status: "cancelled", cancellation_reason: "abandoned_payment_timeout" });
    expect(slotUpdates[0].values).toEqual({ status: "available", booked_by: null, booking_id: null });
    expect(slotUpdates[0].builder.eq).toHaveBeenCalledWith("id", "slot1");
    expect(rpcCalls).toEqual([{ fn: "release_promo_use", args: { p_booking: "b1" } }]);
    expect(r).toMatchObject({ scanned: 1, cancelled: 1, skippedPaid: 0, errors: [] });
  });

  it("cancels only while the row is still pending + payment_status none", async () => {
    selected = [row({ payment_intent_id: null })];
    await run();
    const u = bookingUpdates[0].builder;
    expect(u.eq).toHaveBeenCalledWith("id", "b1");
    expect(u.eq).toHaveBeenCalledWith("status", "pending");
    expect(u.eq).toHaveBeenCalledWith("payment_status", "none");
  });

  it("a booking without a slot id cancels without a slot update", async () => {
    selected = [row({ payment_intent_id: null, slot_id: null })];
    const r = await run();
    expect(slotUpdates).toHaveLength(0);
    expect(r.cancelled).toBe(1);
  });
});

describe("GET /api/cron/abandon-sweep: PaymentIntent status decides", () => {
  it.each(["succeeded", "processing", "requires_capture"])(
    "%s: money moved or is moving, so the booking is never cancelled, slot not freed, PI not voided",
    async (status) => {
      retrieve.mockResolvedValue({ status });
      const r = await run();
      expect(cancel).not.toHaveBeenCalled();
      expect(bookingUpdates).toHaveLength(0);
      expect(slotUpdates).toHaveLength(0);
      expect(rpcCalls).toHaveLength(0);
      expect(r).toMatchObject({ cancelled: 0, skippedPaid: 1 });
    }
  );

  it.each(["requires_payment_method", "requires_confirmation", "requires_action", "canceled"])(
    "%s: genuinely abandoned, the PI is voided BEFORE the booking is cancelled, slot freed, promo released",
    async (status) => {
      retrieve.mockResolvedValue({ status });
      const r = await run();
      expect(cancel).toHaveBeenCalledExactlyOnceWith("pi_1");
      expect(cancel.mock.invocationCallOrder[0]).toBeLessThan(bookingUpdates[0].builder.eq.mock.invocationCallOrder[0]);
      expect(slotUpdates).toHaveLength(1);
      expect(rpcCalls.map((c) => c.fn)).toEqual(["release_promo_use"]);
      expect(r).toMatchObject({ cancelled: 1, skippedPaid: 0 });
    }
  );

  it("an unreadable PI (retrieve throws) is skipped: no cancel on uncertainty, error reported, batch continues", async () => {
    selected = [row({ id: "b1", payment_intent_id: "pi_1" }), row({ id: "b2", slot_id: "slot2", payment_intent_id: "pi_2" })];
    retrieve.mockRejectedValueOnce(new Error("no such payment_intent")).mockResolvedValueOnce({ status: "requires_payment_method" });
    cancelResult = { data: [{ id: "b2" }], error: null };
    const r = await run();
    expect(cancel).toHaveBeenCalledExactlyOnceWith("pi_2");
    expect(bookingUpdates).toHaveLength(1);
    expect(bookingUpdates[0].builder.eq).toHaveBeenCalledWith("id", "b2");
    expect(r.cancelled).toBe(1);
    expect(r.errors[0]).toContain("PI retrieve failed");
  });

  it("a PI void that errors (already transitioned) does not stop the booking cancel, per the route's documented behaviour", async () => {
    retrieve.mockResolvedValue({ status: "requires_payment_method" });
    cancel.mockRejectedValue(new Error("cannot cancel"));
    const r = await run();
    expect(r.cancelled).toBe(1);
  });
});

describe("GET /api/cron/abandon-sweep: concurrent webhook and partial failures", () => {
  it("0 rows matched (webhook confirmed it meanwhile): counted as skippedPaid, slot and promo untouched", async () => {
    selected = [row({ payment_intent_id: null })];
    cancelResult = { data: [], error: null };
    const r = await run();
    expect(slotUpdates).toHaveLength(0);
    expect(rpcCalls).toHaveLength(0);
    expect(r).toMatchObject({ cancelled: 0, skippedPaid: 1 });
  });

  it("a DB error on the cancel update is reported and nothing downstream runs", async () => {
    selected = [row({ payment_intent_id: null })];
    cancelResult = { data: null, error: { message: "db down" } };
    const r = await run();
    expect(slotUpdates).toHaveLength(0);
    expect(rpcCalls).toHaveLength(0);
    expect(r.cancelled).toBe(0);
    expect(r.errors[0]).toContain("cancel update failed");
  });

  it("a slot-free failure is surfaced but the cancelled booking still counts and the promo is still released", async () => {
    selected = [row({ payment_intent_id: null })];
    slotResult = { data: null, error: { message: "slot locked" } };
    const r = await run();
    expect(r.cancelled).toBe(1);
    expect(r.errors[0]).toContain("slot free failed");
    expect(rpcCalls.map((c) => c.fn)).toEqual(["release_promo_use"]);
  });

  it("a failing release_promo_use never blocks the sweep", async () => {
    selected = [row({ payment_intent_id: null })];
    promoRelease = { data: null, error: { message: "rpc down" } };
    const r = await run();
    expect(r.cancelled).toBe(1);
  });
});
