// tests/api/walkin/tip.test.ts
//
// POST /api/walkin/tip: guest tip on a walk-in ticket. Drives the REAL route; the token lookup,
// feature flag, rate limiter, Stripe and Supabase are stubbed. No DB, no network.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/feature-flags", () => ({ checkFeatureEnabled: vi.fn(() => Promise.resolve(null)) }));
vi.mock("@/lib/ratelimit", () => ({
  applyRateLimit: vi.fn(() => Promise.resolve(null)),
  paymentLimiter: {},
  getClientIp: () => "1.2.3.4",
}));

type Entry = { id: string; salon_id: string; assigned_barber_id: string | null; preferred_barber_id: string | null; customer_id: string | null; completed_at: string | null };
let entry: Entry | null;
vi.mock("@/lib/walkin/authz", () => ({ findQueueEntryByToken: vi.fn(() => Promise.resolve(entry)) }));

const piRetrieve = vi.fn();
const piUpdate = vi.fn();
const piCreate = vi.fn();
const piCancel = vi.fn();
vi.mock("@/lib/stripe", () => ({
  getStripe: () => ({ paymentIntents: { retrieve: piRetrieve, update: piUpdate, create: piCreate, cancel: piCancel } }),
}));

let salon: { stripe_account_id: string | null; accepts_online_payment: boolean } | null;
let existingTip: { id: string; stripe_payment_intent_id: string } | null;
let tipInserts: Record<string, unknown>[];
let tipUpdates: Record<string, unknown>[];
let touchedTables: string[];

vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      touchedTables.push(table);
      if (table === "salons") return makeQueryBuilder({ data: salon, error: null });
      if (table === "staff_members") return makeQueryBuilder({ data: null, error: null });
      if (table === "tips") {
        const b = makeQueryBuilder({ data: existingTip, error: null });
        b.insert = vi.fn((v: Record<string, unknown>) => {
          tipInserts.push(v);
          return makeQueryBuilder({ data: { id: "tip_new" }, error: null });
        });
        b.update = vi.fn((v: Record<string, unknown>) => { tipUpdates.push(v); return makeQueryBuilder({ data: null, error: null }); });
        return b;
      }
      throw new Error(`unexpected table ${table}`);
    },
  }),
}));

const NOW = new Date("2026-11-20T12:00:00.000Z");
const DAY = 24 * 3600 * 1000;

async function post(amount = 500) {
  const { POST } = await import("@/app/api/walkin/tip/route");
  const res = await POST(new NextRequest("http://localhost/api/walkin/tip", { method: "POST", body: JSON.stringify({ token: "tok_12345678", amount }) }));
  return { status: res.status, json: await res.json() };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  entry = { id: "q1", salon_id: "s1", assigned_barber_id: null, preferred_barber_id: null, customer_id: null, completed_at: new Date(NOW.getTime() - DAY).toISOString() };
  salon = { stripe_account_id: "acct_1", accepts_online_payment: true };
  existingTip = null; tipInserts = []; tipUpdates = []; touchedTables = [];
  piRetrieve.mockReset(); piUpdate.mockReset(); piCreate.mockReset(); piCancel.mockReset();
  piCreate.mockResolvedValue({ id: "pi_new", client_secret: "secret_new" });
  piUpdate.mockResolvedValue({ id: "pi_open", client_secret: "secret_open" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.useRealTimers());

describe("7-day tip window", () => {
  it("is still open at exactly 7 days (strictly older than 7d expires)", async () => {
    entry!.completed_at = new Date(NOW.getTime() - 7 * DAY).toISOString();
    expect((await post()).status).toBe(201);
  });

  it("410 tip_window_expired 1 ms past 7 days, before any salon or Stripe lookup", async () => {
    entry!.completed_at = new Date(NOW.getTime() - 7 * DAY - 1).toISOString();
    const r = await post();
    expect(r.status).toBe(410);
    expect(r.json.error).toBe("tip_window_expired");
    expect(touchedTables).toEqual([]);
    expect(piCreate).not.toHaveBeenCalled();
  });

  it("a ticket that is not completed yet is never expired", async () => {
    entry!.completed_at = null;
    expect((await post()).status).toBe(201);
  });
});

describe("connected account", () => {
  it.each([
    ["no stripe_account_id", { stripe_account_id: null, accepts_online_payment: true }],
    ["accepts_online_payment off", { stripe_account_id: "acct_1", accepts_online_payment: false }],
    ["no salon row", null],
  ])("409 with %s, nothing created", async (_n, s) => {
    salon = s as typeof salon;
    const r = await post();
    expect(r.status).toBe(409);
    expect(piCreate).not.toHaveBeenCalled();
    expect(tipInserts).toHaveLength(0);
  });

  it("an unknown token is 404", async () => {
    entry = null;
    expect((await post()).status).toBe(404);
  });
});

describe("intent reuse", () => {
  it("an open pending intent is updated to the new amount and reused: no second PaymentIntent, no second tip row", async () => {
    existingTip = { id: "tip_1", stripe_payment_intent_id: "pi_open" };
    piRetrieve.mockResolvedValue({ status: "requires_payment_method" });
    const r = await post(800);
    expect(r.status).toBe(200);
    expect(r.json.clientSecret).toBe("secret_open");
    expect(piUpdate).toHaveBeenCalledExactlyOnceWith("pi_open", { amount: 800 });
    expect(piCreate).not.toHaveBeenCalled();
    expect(tipInserts).toHaveLength(0);
    expect(tipUpdates).toEqual([{ amount: 800 }]);
  });

  it.each(["succeeded", "processing", "canceled"])("a %s intent is not reused: a fresh one is created at the tip amount with no platform fee", async (status) => {
    existingTip = { id: "tip_1", stripe_payment_intent_id: "pi_done" };
    piRetrieve.mockResolvedValue({ status });
    const r = await post(800);
    expect(r.status).toBe(201);
    expect(piUpdate).not.toHaveBeenCalled();
    const params = piCreate.mock.calls[0][0];
    expect(params).toMatchObject({ amount: 800, currency: "chf", transfer_data: { destination: "acct_1" } });
    expect(params).not.toHaveProperty("application_fee_amount");
    expect(tipInserts).toEqual([expect.objectContaining({ walkin_queue_id: "q1", amount: 800, status: "pending" })]);
  });
});
