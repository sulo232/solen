// tests/api/cron/release-payments.test.ts
//
// GET /api/cron/release-payments: captures held payments 24h after completion. Drives the real
// route; auth, cron-run wrapper, Stripe and Supabase are stubbed. Selection is a DB filter, so the
// test asserts the exact filter calls (the stub cannot evaluate them); the capture -> compare-and-set
// -> audit sequence and the concurrent-loss paths are asserted on behaviour.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

let authOk = true;
vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(authOk)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_name: string, fn: () => Promise<unknown>) => Response.json(await fn()),
}));

const capture = vi.fn();
const retrieve = vi.fn();
vi.mock("@/lib/stripe", () => ({ getStripe: () => ({ paymentIntents: { capture, retrieve } }) }));

type Booking = { id: string; payment_intent_id: string | null; paid_amount: number; salon_id: string };
let selected: Booking[] = [];
let claim: { data: unknown; error: { message: string } | null } = { data: { id: "b1" }, error: null };
let selectBuilder: any;
let updates: { values: unknown; builder: any }[] = [];
let audits: unknown[] = [];

vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      if (table === "audit_log") {
        const b = makeQueryBuilder({ data: null, error: null });
        b.insert = vi.fn((v: unknown) => { audits.push(v); return b; });
        return b;
      }
      if (table !== "bookings") throw new Error(`unexpected table ${table}`);
      const b = makeQueryBuilder({ data: selected, error: null });
      b.update = vi.fn((values: unknown) => {
        const u = makeQueryBuilder(claim);
        updates.push({ values, builder: u });
        return u;
      });
      selectBuilder ??= b;
      return b;
    },
  }),
}));

const NOW = new Date("2026-11-20T12:00:00.000Z");
const b1: Booking = { id: "b1", payment_intent_id: "pi_1", paid_amount: 5000, salon_id: "s1" };
const b2: Booking = { id: "b2", payment_intent_id: "pi_2", paid_amount: 7000, salon_id: "s1" };

async function run() {
  const { GET } = await import("@/app/api/cron/release-payments/route");
  const res = await GET(new NextRequest("http://localhost/api/cron/release-payments", { headers: { authorization: "Bearer secret" } }));
  return { status: res.status, json: await res.json() };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  authOk = true; selected = [b1]; claim = { data: { id: "b1" }, error: null };
  selectBuilder = undefined; updates = []; audits = [];
  capture.mockReset(); capture.mockResolvedValue({});
  retrieve.mockReset(); retrieve.mockResolvedValue({ status: "requires_capture" });
});
afterEach(() => vi.useRealTimers());

describe("GET /api/cron/release-payments", () => {
  it("rejects a bad cron secret before touching Stripe or the DB", async () => {
    authOk = false;
    expect((await run()).status).toBe(401);
    expect(capture).not.toHaveBeenCalled();
    expect(selectBuilder).toBeUndefined();
  });

  it("selects only completed + deposit_held + older than 24h, not walk-in, with a PI", async () => {
    await run();
    const eq = selectBuilder.eq.mock.calls;
    expect(eq).toContainEqual(["status", "completed"]);
    expect(eq).toContainEqual(["payment_status", "deposit_held"]);
    expect(selectBuilder.not).toHaveBeenCalledWith("payment_intent_id", "is", null);
    expect(selectBuilder.neq).toHaveBeenCalledWith("paid_via", "walk_in");
    // exactly 24h before now (strictly older than: .lt, not .lte)
    expect(selectBuilder.lt).toHaveBeenCalledWith("completed_at", new Date(NOW.getTime() - 24 * 3600 * 1000).toISOString());
  });

  it("captures the PI, flips deposit_held -> paid behind a compare-and-set, and audits", async () => {
    const r = await run();
    expect(capture).toHaveBeenCalledExactlyOnceWith("pi_1");
    expect(updates).toHaveLength(1);
    expect(updates[0].values).toEqual({ payment_status: "paid" });
    expect(updates[0].builder.eq).toHaveBeenCalledWith("id", "b1");
    expect(updates[0].builder.eq).toHaveBeenCalledWith("payment_status", "deposit_held");
    expect(audits).toEqual([expect.objectContaining({ action: "payment_released", target_id: "b1", metadata: { amount: 5000, payment_intent_id: "pi_1" } })]);
    expect(r.json).toMatchObject({ released: 1, failed: 0, processed: 1 });
  });

  it("a lost compare-and-set (row no longer deposit_held) is a failure: no audit row, not counted as released", async () => {
    claim = { data: null, error: null };
    const r = await run();
    expect(audits).toHaveLength(0);
    expect(r.json.released).toBe(0);
    expect(r.json.failed).toBe(1);
    expect(r.json.errors[0]).toContain("concurrent update");
  });

  it("a DB error on the claim is a failure, not a release", async () => {
    claim = { data: null, error: { message: "db down" } };
    const r = await run();
    expect(r.json).toMatchObject({ released: 0, failed: 1 });
    expect(audits).toHaveLength(0);
  });

  it("a Stripe capture error (e.g. already captured by an overlapping run) never flips the booking, and the batch continues", async () => {
    selected = [b1, b2];
    capture.mockRejectedValueOnce(new Error("payment_intent_unexpected_state"));
    const r = await run();
    expect(capture.mock.calls.map((c) => c[0])).toEqual(["pi_1", "pi_2"]);
    expect(updates).toHaveLength(1);                         // only b2 reached the claim
    expect(updates[0].builder.eq).toHaveBeenCalledWith("id", "b2");
    expect(r.json).toMatchObject({ released: 1, failed: 1, processed: 2 });
    expect(r.json.errors[0]).toContain("b1");
  });

  it("a PI already succeeded at Stripe is reconciled with the same compare-and-set and audit, never captured again", async () => {
    retrieve.mockResolvedValue({ status: "succeeded" });
    const r = await run();
    expect(capture).not.toHaveBeenCalled();
    expect(updates).toHaveLength(1);
    expect(updates[0].values).toEqual({ payment_status: "paid" });
    expect(updates[0].builder.eq).toHaveBeenCalledWith("id", "b1");
    expect(updates[0].builder.eq).toHaveBeenCalledWith("payment_status", "deposit_held");
    expect(audits).toEqual([expect.objectContaining({ action: "payment_released", target_id: "b1" })]);
    expect(r.json).toMatchObject({ released: 1, failed: 0, errors: [] });
  });

  it("a succeeded PI whose charge was fully refunded is not marked paid, no audit, and is reported", async () => {
    retrieve.mockResolvedValue({ status: "succeeded", latest_charge: { refunded: true } });
    const r = await run();
    expect(capture).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
    expect(audits).toHaveLength(0);
    expect(r.json).toMatchObject({ released: 0, failed: 1 });
    expect(r.json.errors[0]).toContain("b1");
    expect(r.json.errors[0]).toContain("refunded");
    expect(retrieve).toHaveBeenCalledWith("pi_1", { expand: ["latest_charge"] });
  });

  it("a succeeded PI with a non-refunded charge is still reconciled", async () => {
    retrieve.mockResolvedValue({ status: "succeeded", latest_charge: { refunded: false } });
    const r = await run();
    expect(capture).not.toHaveBeenCalled();
    expect(updates).toHaveLength(1);
    expect(r.json).toMatchObject({ released: 1, failed: 0, errors: [] });
  });

  it.each(["canceled", "processing", "requires_payment_method"])("a %s PI gets no capture call, no flip and an error", async (status) => {
    retrieve.mockResolvedValue({ status });
    const r = await run();
    expect(capture).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
    expect(audits).toHaveLength(0);
    expect(r.json).toMatchObject({ released: 0, failed: 1 });
    expect(r.json.errors[0]).toContain(status);
  });

  it("a claim write error after a successful capture is reported in errors, and the next run reconciles instead of re-capturing", async () => {
    claim = { data: null, error: { message: "db down" } };
    const first = await run();
    expect(first.json.errors).toEqual(["booking b1: db down"]);
    expect(capture).toHaveBeenCalledTimes(1);

    claim = { data: { id: "b1" }, error: null };
    retrieve.mockResolvedValue({ status: "succeeded" }); // Stripe now reports the capture
    const second = await run();
    expect(capture).toHaveBeenCalledTimes(1);            // no second capture
    expect(second.json).toMatchObject({ released: 1, failed: 0, errors: [] });
  });

  it("a Stripe retrieve error is reported and neither captures nor flips the booking", async () => {
    retrieve.mockRejectedValue(new Error("stripe down"));
    const r = await run();
    expect(capture).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
    expect(r.json).toMatchObject({ released: 0, failed: 1, errors: ["booking b1: stripe down"] });
  });

  it("an empty batch is a clean no-op", async () => {
    selected = [];
    expect((await run()).json).toMatchObject({ released: 0, failed: 0, processed: 0 });
    expect(capture).not.toHaveBeenCalled();
  });
});
