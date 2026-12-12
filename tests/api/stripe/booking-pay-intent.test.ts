// tests/api/stripe/booking-pay-intent.test.ts
//
// POST /api/stripe/booking-pay-intent: the amount and application_fee_amount handed to
// stripe.paymentIntents.create. Drives the REAL route and the REAL loyalty/perks + credit-cap
// helpers; only Supabase (table-aware stub + rpc table), Stripe, the rate limiter and the
// feature-flag/spend-flag reads are mocked. No network, no DB.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";
import { createHash } from "node:crypto";

const BOOKING_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const SALON_ID = "33333333-3333-4333-8333-333333333333";
const GUEST_TOKEN = "guest-fixture-token";

// ---- mocks -------------------------------------------------------------------------------
vi.mock("@/lib/ratelimit", () => ({
  applyRateLimit: vi.fn(() => Promise.resolve(null)),
  paymentLimiter: {},
  getClientIp: () => "1.2.3.4",
}));
vi.mock("@/lib/feature-flags", () => ({ checkFeatureEnabled: vi.fn(() => Promise.resolve(null)) }));

let spendFlags: Record<string, boolean> = {};
let creditBalanceRappen = 0;
vi.mock("@/lib/credits/redeem", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/credits/redeem")>();
  return {
    ...actual,
    isMoneySpendFlagEnabled: (_db: unknown, k: string) => Promise.resolve(!!spendFlags[k]),
    getAvailableCreditRappen: () => Promise.resolve(creditBalanceRappen),
  };
});

const piCreate = vi.fn();
const piUpdate = vi.fn();
const piCancel = vi.fn();
vi.mock("@/lib/stripe", () => ({
  toRappen: (chf: number) => Math.round(chf * 100),
  stripe: {
    customers: { create: vi.fn(() => Promise.resolve({ id: "cus_1" })) },
    paymentIntents: {
      create: (...a: unknown[]) => piCreate(...a),
      update: (...a: unknown[]) => piUpdate(...a),
      cancel: (...a: unknown[]) => piCancel(...a),
      retrieve: vi.fn(() => Promise.resolve({ status: "requires_payment_method" })),
    },
  },
}));

// Table rows + rpc results the stub serves; reset in beforeEach.
type Rows = Record<string, Record<string, unknown> | null>;
let rows: Rows = {};
let bundleItems: { service_id: string }[] = [];
let bundleReadFailed = false;
let rpcResults: Record<string, { data: unknown; error: { message: string } | null }> = {};
let rpcCalls: { fn: string; args: Record<string, unknown> }[] = [];
let rpcThrows = false;
let authUserId: string | null = null;
let stampResult: { data: { id: string } | null; error: { message: string } | null };
let stampFilters: [string, string, unknown][];

vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: () =>
    Promise.resolve({ auth: { getUser: () => Promise.resolve({ data: { user: authUserId ? { id: authUserId } : null } }) } }),
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      if (table === "service_bundle_items") return makeQueryBuilder({ data: bundleItems, error: null });
      if (table === "service_bundles" && bundleReadFailed) return makeQueryBuilder({ data: null, error: { message: "timeout" } });
      if (!(table in rows)) throw new Error(`unexpected table ${table}`);
      const builder = makeQueryBuilder({ data: rows[table], error: null });
      if (table === "bookings") {
        let writing = false;
        builder.update = vi.fn(() => { writing = true; return builder; });
        builder.eq = vi.fn((key: string, value: unknown) => { if (writing) stampFilters.push(["eq", key, value]); return builder; });
        builder.is = vi.fn((key: string, value: unknown) => { if (writing) stampFilters.push(["is", key, value]); return builder; });
        builder.maybeSingle = vi.fn(() => Promise.resolve(writing ? stampResult : { data: rows[table], error: null }));
      }
      return builder;
    },
    rpc: (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args });
      if (rpcThrows && fn === "release_unpaid_booking") return Promise.reject(new Error("fixture failure"));
      return Promise.resolve(rpcResults[fn] ?? { data: null, error: null });
    },
  }),
}));

// ---- fixtures ----------------------------------------------------------------------------
const booking = (o: Record<string, unknown> = {}) => ({
  id: BOOKING_ID, user_id: null, salon_id: SALON_ID, service_id: "svc1", slot_id: "slot1",
  starts_at: "2026-12-01T10:00:00Z", staff_member_id: null, status: "pending", payment_status: "none", payment_intent_id: null,
  updated_at: "2026-12-01T09:00:00Z", access_token_hash: createHash("sha256").update(GUEST_TOKEN).digest("hex"), access_token_expires_at: "2099-01-01T00:00:00Z",
  guest_email: "g@example.ch", guest_name: "G", extras_addons: null, promo_code: null, bundle_id: null, ...o,
});
const salon = (o: Record<string, unknown> = {}) => ({
  name: "Salon A", stripe_account_id: "acct_1", accepts_online_payment: true, payment_mode: "prepay",
  deposit_percent: 20, member_commission_waiver_rate: 0.02, ...o,
});
const promo = (o: Record<string, unknown> = {}) => ({
  id: "p1", code: "SAVE10", discount_type: "percent", discount_value: 10, min_booking_amount: 0, max_uses: null,
  current_uses: 0, salon_id: null, valid_from: null, valid_until: null, is_active: true, min_tier: null, ...o,
});

function setup(o: { booking?: object; salon?: object; price?: number; commissionPct?: number | null; promo?: object | null; tier?: string; perks?: object | null } = {}) {
  rows = {
    bookings: o.booking ?? booking(),
    salons: o.salon ?? salon(),
    services: { price: o.price ?? 100, salon_id: SALON_ID, is_active: true, name_de: "Schnitt", name_en: "Cut", name_fr: null, name_it: null },
    profiles: { locale: "de", stripe_customer_id: "cus_1", display_name: "U", email: "u@example.ch" },
    promo_codes: o.promo === undefined ? null : o.promo,
    availability_slots: { id: "slot1", status: "booked", booking_id: BOOKING_ID },
    platform_settings: o.commissionPct === null ? null : { value: { rate_percent: o.commissionPct ?? 15 } },
    tier_perks: o.perks === undefined ? null : o.perks,
  };
  rpcResults = { current_user_tier: { data: o.tier ?? "base", error: null } };
}

async function post(body: Record<string, unknown> = {}) {
  const { POST } = await import("@/app/api/stripe/booking-pay-intent/route");
  const res = await POST(new NextRequest("http://localhost/api/stripe/booking-pay-intent", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ booking_id: BOOKING_ID, access_token: GUEST_TOKEN, ...body }),
  }));
  return { status: res.status, json: await res.json() };
}
const params = () => piCreate.mock.calls[0][0] as Record<string, any>;
const rpcNames = () => rpcCalls.map((c) => c.fn);

beforeEach(() => {
  bundleItems = []; bundleReadFailed = false;
  piCreate.mockReset();
  piUpdate.mockReset();
  piCancel.mockReset(); piCancel.mockResolvedValue({});
  stampResult = { data: { id: BOOKING_ID }, error: null }; stampFilters = [];
  piCreate.mockImplementation((p: any) =>
    Promise.resolve({ id: "pi_1", client_secret: "sec", status: "requires_payment_method", amount: p.amount, application_fee_amount: p.application_fee_amount, metadata: p.metadata }));
  piUpdate.mockResolvedValue({});
  rpcCalls = []; rpcThrows = false; spendFlags = {}; creditBalanceRappen = 0; authUserId = null;
  setup();
});

describe("reconcile the server booking price before collecting payment", () => {
  it("charges the selected option and extras exactly once", async () => {
    setup({ booking: booking({ price_paid: 110, extras_addons: JSON.stringify([{ price: -20 }, { price: 30 }]) }) });
    expect((await post()).status).toBe(200);
    expect(params().amount).toBe(11000);
    expect(stampFilters).toEqual(expect.arrayContaining([["eq", "status", "pending"], ["eq", "payment_status", "none"], ["is", "payment_intent_id", null]]));
  });

  it.each([{ price_paid: 90 }, { extras_addons: "invalid" }, { extras_addons: "[{}]" }])("refuses a changed or unreadable price", async patch => {
    setup({ booking: booking(patch) });
    expect((await post()).status).toBe(409);
    expect(piCreate).not.toHaveBeenCalled();
    expect(rpcNames()).toEqual(["release_unpaid_booking"]);
  });
});

describe("authorization and atomic quote refusal", () => {
  it.each(["inactive", "incomplete", "mismatched", "transient"])("handles a %s bundle before any monetary effect", async (scenario) => {
    setup({ booking: booking({ bundle_id: "bundle" }) });
    rows.service_bundles = { id: "bundle", salon_id: SALON_ID, is_active: scenario !== "inactive" };
    bundleItems = [{ service_id: "primary" }, { service_id: "extra" }];
    if (scenario === "incomplete") bundleItems.pop();
    bundleReadFailed = scenario === "transient";
    rpcResults.release_unpaid_booking = { data: BOOKING_ID, error: null };
    const result = await post();
    if (bundleReadFailed) {
      expect(result).toMatchObject({ status: 503, json: { code: "DB_ERROR" } });
      expect(rpcCalls).toEqual([]);
    } else {
      expect(result).toMatchObject({ status: 409, json: { code: "PRICE_CHANGED", released: true } });
      expect(rpcCalls).toEqual([{ fn: "release_unpaid_booking", args: {
        p_booking_id: BOOKING_ID, p_user_id: null, p_slot_id: "slot1", p_updated_at: "2026-12-01T09:00:00Z",
      } }]);
    }
    expect(piCreate).not.toHaveBeenCalled(); expect(piUpdate).not.toHaveBeenCalled();
  });

  it("requires the guest token and accepts only its valid unexpired proof", async () => {
    expect((await post({ access_token: undefined })).status).toBe(403);
    expect((await post({ access_token: "wrong" })).status).toBe(403);
    setup({ booking: booking({ access_token_expires_at: "2000-01-01T00:00:00Z" }) });
    expect((await post()).status).toBe(403);
    expect(piCreate).not.toHaveBeenCalled(); expect(rpcCalls).toHaveLength(0);
    setup(); expect((await post()).status).toBe(200);
  });

  it("requires the matching account for a user booking", async () => {
    setup({ booking: booking({ user_id: USER_ID }) });
    expect((await post()).status).toBe(403);
    authUserId = "33333333-3333-4333-8333-333333333333";
    expect((await post()).status).toBe(403);
    expect(piCreate).not.toHaveBeenCalled(); expect(rpcCalls).toHaveLength(0);
    authUserId = USER_ID; expect((await post()).status).toBe(200);
  });

  it.each([
    [{ price_paid: 90 }, "PRICE_CHANGED", 409],
    [{ extras_addons: "bad" }, "INVALID_PRICE", 409],
  ])("releases the exact pending booking for %s before money side effects", async (patch, code, status) => {
    setup({ booking: booking(patch) });
    rpcResults.release_unpaid_booking = { data: BOOKING_ID, error: null };
    const result = await post();
    expect(result).toMatchObject({
      status,
      json: { code, released: true, type: "about:blank", status, title: "Conflict", detail: result.json.error },
    });
    expect(rpcCalls).toEqual([{ fn: "release_unpaid_booking", args: { p_booking_id: BOOKING_ID, p_user_id: null, p_slot_id: "slot1", p_updated_at: "2026-12-01T09:00:00Z" } }]);
    expect(piCreate).not.toHaveBeenCalled(); expect(piUpdate).not.toHaveBeenCalled();
  });

  it.each([null, "another-booking", { error: "db" }])("does not claim release on absent, wrong or failed result %j", async (result) => {
    setup({ booking: booking({ price_paid: 90 }) });
    rpcResults.release_unpaid_booking = typeof result === "object" && result !== null
      ? { data: null, error: { message: "db" } } : { data: result, error: null };
    expect((await post()).json.released).toBeUndefined();
    expect(piCreate).not.toHaveBeenCalled();
  });

  it("does not claim release when the RPC rejects", async () => {
    setup({ booking: booking({ price_paid: 90 }) }); rpcThrows = true;
    expect((await post()).json.released).toBeUndefined();
    expect(piCreate).not.toHaveBeenCalled();
  });

  it("releases an invalid below-minimum price before creating an intent", async () => {
    setup({ price: 0.49 }); rpcResults.release_unpaid_booking = { data: BOOKING_ID, error: null };
    expect(await post()).toMatchObject({
      status: 400,
      json: { code: "INVALID_PRICE", released: true, type: "about:blank", status: 400, title: "Bad Request", detail: expect.any(String) },
    });
    expect(piCreate).not.toHaveBeenCalled();
  });

  it("refuses an unexpected stamp identity and cancels the unowned intent", async () => {
    stampResult = { data: { id: "wrong" }, error: null };
    const result = await post();
    expect(result.status).toBe(500); expect(result.json.client_secret).toBeUndefined();
    expect(piCancel).toHaveBeenCalledWith("pi_1");
  });

  it.each([
    { slot_id: null }, { payment_status: "unpaid" }, { payment_intent_id: "pi_existing" },
    { status: "confirmed" }, { status: "pending_approval" },
  ])("does not release an ineligible booking %j", async (patch) => {
    setup({ booking: booking({ ...patch, price_paid: 90 }) });
    expect((await post()).json.released).toBeUndefined();
    expect(rpcNames()).not.toContain("release_unpaid_booking"); expect(piCreate).not.toHaveBeenCalled();
  });

  it("replays a completed quote release only for the exact recorded cancellation reason", async () => {
    setup({ booking: booking({ status: "cancelled", cancellation_reason: "checkout_price_changed" }) });
    expect(await post()).toMatchObject({ status: 409, json: { code: "PRICE_CHANGED", released: true } });
    expect((await post({ access_token: "wrong" })).status).toBe(403);
    setup({ booking: booking({ status: "cancelled", cancellation_reason: "customer" }) });
    expect((await post()).json.released).toBeUndefined();
    expect(rpcCalls).toHaveLength(0); expect(piCreate).not.toHaveBeenCalled();
  });

  it("never releases paid bookings", async () => {
    setup({ booking: booking({ payment_status: "paid", price_paid: 90 }) });
    expect((await post()).json.code).toBe("ALREADY_PAID");
    expect(rpcCalls).toHaveLength(0); expect(piCreate).not.toHaveBeenCalled();
  });
});

// ---- deposit amount ----------------------------------------------------------------------
describe("deposit amount = max(50, round(full * pct / 100)), pct clamped 1..100, default 20", () => {
  const dep = (deposit_percent: unknown, price = 100) => setup({ salon: salon({ payment_mode: "deposit", deposit_percent }), price });

  it("charges deposit_percent of the full price and takes the commission on that amount", async () => {
    dep(30);
    const r = await post();
    expect(r.status).toBe(200);
    expect(params().amount).toBe(3000);
    expect(params().application_fee_amount).toBe(450); // 15% of 3000
    expect(params().metadata.deposit_percent).toBe("30");
    expect(r.json.remaining_at_salon).toBe(70);
  });

  it.each([[0], [null], ["abc"]])("deposit_percent %j falls back to the default of 20 percent", async (pct) => {
    dep(pct);
    await post();
    expect(params().amount).toBe(2000);
    expect(params().metadata.deposit_percent).toBe("20");
  });

  it("clamps above 100 to the full price and below 1 to 1%", async () => {
    dep(150); await post();
    expect(params().amount).toBe(10000);
    piCreate.mockClear();
    dep(-5); await post();
    expect(params().amount).toBe(100); // 1% of CHF 100
  });

  it("a tiny price is floored at the 50 Rappen Stripe minimum", async () => {
    dep(20, 1); // 20% of CHF 1.00 = 20 Rappen
    await post();
    expect(params().amount).toBe(50);
  });

  it("rounds to whole Rappen", async () => {
    dep(33, 99.99); // 9999 * 0.33 = 3299.67
    await post();
    expect(params().amount).toBe(3300);
  });

  it("prepay and unset payment_mode charge the full price", async () => {
    await post();
    expect(params().amount).toBe(10000);
    piCreate.mockClear();
    setup({ salon: salon({ payment_mode: undefined }) });
    await post();
    expect(params().amount).toBe(10000);
  });
});

// ---- commission --------------------------------------------------------------------------
describe("commission = round(amount * rate), rate from platform_settings else the default", () => {
  it("uses the configured rate_percent", async () => {
    setup({ commissionPct: 10 });
    await post();
    expect(params().application_fee_amount).toBe(1000);
    expect(params().transfer_data).toEqual({ destination: "acct_1" });
  });

  it("falls back to DEFAULT_COMMISSION_RATE_PERCENT (15) when the platform_settings row is missing", async () => {
    setup({ commissionPct: null });
    await post();
    expect(params().application_fee_amount).toBe(1500);
  });

  it("falls back to the default when the row has no rate_percent", async () => {
    setup();
    rows.platform_settings = { value: {} };
    await post();
    expect(params().application_fee_amount).toBe(1500);
  });

  it("rounds the fee to whole Rappen", async () => {
    setup({ price: 33.33 }); // 3333 * 0.15 = 499.95
    await post();
    expect(params().application_fee_amount).toBe(500);
  });

  it("a salon without a Connect account (dev fallback) carries no fee and no transfer_data", async () => {
    setup({ salon: salon({ stripe_account_id: null }) });
    await post();
    expect(params().application_fee_amount).toBeUndefined();
    expect(params().transfer_data).toBeUndefined();
  });
});

// ---- member waiver -----------------------------------------------------------------------
describe("Solen Plus member waiver on the commission", () => {
  const member = (o: { price?: number; waiver?: number; pct?: number } = {}) => {
    authUserId = USER_ID;
    setup({
      booking: booking({ user_id: USER_ID }),
      salon: salon({ member_commission_waiver_rate: o.waiver ?? 0.02 }),
      price: o.price ?? 100,
      tier: "gold",
      perks: { tier: "gold", discount_pct: o.pct ?? 0.05, max_discount_uses_per_window: null },
    });
  };

  it("reduces charge and fee by the same waiver-capped discount (salon payout unchanged)", async () => {
    member();
    const r = await post();
    expect(params().amount).toBe(9800);               // 10000 - min(500 pct, 200 waiver cap)
    expect(params().application_fee_amount).toBe(1300); // 1500 - 200
    expect(params().amount - params().application_fee_amount).toBe(10000 - 1500);
    expect(params().metadata.applied_tier).toBe("gold");
    expect(r.json.member_discount).toBe(2);
  });

  it("never drives the charge below 50 Rappen nor the fee below 0", async () => {
    member({ price: 0.55, waiver: 1, pct: 0.5 }); // amount 55, fee 8 (8.25), headroom to floor = 5
    await post();
    expect(params().amount).toBe(50);
    expect(params().application_fee_amount).toBe(3);

    piCreate.mockClear();
    member({ price: 0.6, waiver: 1, pct: 0.5 }); // amount 60, fee 9, headroom 10 -> fee is the binding term
    await post();
    expect(params().amount).toBe(51);
    expect(params().application_fee_amount).toBe(0);
  });

  it("base tier and guests get no discount", async () => {
    authUserId = USER_ID;
    setup({ booking: booking({ user_id: USER_ID }), tier: "base", perks: { tier: "gold", discount_pct: 0.05, max_discount_uses_per_window: null } });
    await post();
    expect(params().amount).toBe(10000);
    expect(params().application_fee_amount).toBe(1500);

    piCreate.mockClear();
    setup(); // guest booking
    await post();
    expect(params().amount).toBe(10000);
    expect(rpcNames()).not.toContain("reserve_member_discount");
  });
});

// ---- promo -------------------------------------------------------------------------------
describe("promo code re-validation", () => {
  const withPromo = (p: object | null, o: { user?: boolean; tier?: string; salon?: object; price?: number } = {}) => {
    authUserId = o.user ? USER_ID : null;
    setup({ booking: booking({ promo_code: "save10", user_id: o.user ? USER_ID : null }), promo: p, tier: o.tier, salon: o.salon, price: o.price });
    rpcResults.reserve_promo_use = { data: true, error: null };
  };
  const day = 86_400_000;
  const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

  it("a valid percent promo lowers the gross and the fee is taken on the post-promo amount", async () => {
    withPromo(promo());
    const r = await post();
    expect(params().amount).toBe(9000);
    expect(params().application_fee_amount).toBe(1350);
    expect(params().metadata.promo_code).toBe("SAVE10");
    expect(params().metadata.promo_discount_rappen).toBe("1000");
    expect(rpcCalls.find((c) => c.fn === "reserve_promo_use")?.args).toEqual({ p_booking: BOOKING_ID, p_code: "SAVE10" });
    expect(r.json.promo_discount).toBe(10);
  });

  it("a fixed promo larger than the price is capped so the charge stays at 50 Rappen", async () => {
    withPromo(promo({ discount_type: "fixed", discount_value: 500 }));
    await post();
    expect(params().amount).toBe(50);
  });

  it.each([
    ["expired (valid_until in the past)", () => promo({ valid_until: iso(-day) })],
    ["not yet valid (valid_from in the future)", () => promo({ valid_from: iso(day) })],
    ["min_booking_amount above the price", () => promo({ min_booking_amount: 150 })],
    ["issued by another salon", () => promo({ salon_id: "99999999-9999-4999-8999-999999999999" })],
    ["no live row (inactive / unknown code)", () => null],
  ])("rejects %s: no discount, no reservation", async (_n, make) => {
    withPromo(make(), { user: true });
    await post();
    expect(params().amount).toBe(10000);
    expect(params().metadata.promo_code).toBe("");
    expect(rpcNames()).not.toContain("reserve_promo_use");
  });

  it("min_tier gold rejects a base member and a guest, accepts a gold member", async () => {
    withPromo(promo({ min_tier: "gold" }), { user: true, tier: "base" });
    await post();
    expect(params().amount).toBe(10000);

    piCreate.mockClear();
    withPromo(promo({ min_tier: "gold" }), { user: false });
    await post();
    expect(params().amount).toBe(10000);

    piCreate.mockClear(); rpcCalls = [];
    withPromo(promo({ min_tier: "gold" }), { user: true, tier: "gold" });
    await post();
    expect(params().amount).toBe(9000);
  });

  it("an exhausted promo (reserve_promo_use returns false) leaves the amount un-discounted", async () => {
    withPromo(promo());
    rpcResults.reserve_promo_use = { data: false, error: null };
    await post();
    expect(params().amount).toBe(10000);
    expect(params().metadata.promo_code).toBe("");
    expect(params().metadata.promo_discount_rappen).toBe("");
  });

  it("a reserve_promo_use error (data null) is not treated as a reservation", async () => {
    withPromo(promo());
    rpcResults.reserve_promo_use = { data: null, error: { message: "boom" } };
    await post();
    expect(params().amount).toBe(10000);
  });

  it("deposit path: the promo is clamped to the deposit minus 50 Rappen but metadata keeps the full discount", async () => {
    withPromo(promo({ discount_value: 50 }), { salon: salon({ payment_mode: "deposit", deposit_percent: 20 }) });
    await post();
    expect(params().amount).toBe(50);                              // deposit 2000 - min(5000, 1950)
    expect(params().metadata.promo_discount_rappen).toBe("1950");
    expect(params().metadata.promo_full_discount_rappen).toBe("5000");
  });

  it("releases the promo reservation when the PaymentIntent cannot be created", async () => {
    withPromo(promo());
    piCreate.mockRejectedValue(new Error("stripe down"));
    const r = await post();
    expect(r.status).toBe(500);
    expect(rpcNames()).toContain("release_promo_use");
  });
});

// ---- voucher / credit cap ----------------------------------------------------------------
describe("voucher and credit spend are capped so the PaymentIntent stays chargeable", () => {
  it("Connect salon: a voucher can only absorb the commission (fee would otherwise go negative)", async () => {
    spendFlags = { vouchers: true };
    rpcResults.redeem_voucher = { data: 15, error: null };
    const r = await post({ voucher_code: "gift1" });
    const call = rpcCalls.find((c) => c.fn === "redeem_voucher")!;
    expect(call.args.p_amount).toBe(15);               // min(9950 floor headroom, 1500 fee)
    expect(call.args.p_code).toBe("GIFT1");
    expect(piUpdate).toHaveBeenCalledWith("pi_1", { amount: 8500, application_fee_amount: 0 });
    expect(r.json.amount).toBe(85);
    expect(r.json.voucher_applied).toBe(15);
  });

  it("no Connect fee (dev): the voucher is capped at charge - 50 Rappen and no fee is sent on update", async () => {
    setup({ salon: salon({ stripe_account_id: null }) });
    spendFlags = { vouchers: true };
    rpcResults.redeem_voucher = { data: 99.5, error: null };
    const r = await post({ voucher_code: "GIFT1" });
    expect(rpcCalls.find((c) => c.fn === "redeem_voucher")!.args.p_amount).toBe(99.5);
    expect(piUpdate).toHaveBeenCalledWith("pi_1", { amount: 50 });
    expect(r.json.amount).toBe(0.5);
  });

  it("credits are applied first; the voucher then sees a zero fee headroom and is not redeemed", async () => {
    authUserId = USER_ID;
    setup({ booking: booking({ user_id: USER_ID }) });
    spendFlags = { credits: true, vouchers: true };
    creditBalanceRappen = 100_000;
    rpcResults.redeem_user_credits = { data: 15, error: null };
    await post({ voucher_code: "GIFT1" });
    expect(rpcCalls.find((c) => c.fn === "redeem_user_credits")!.args.p_amount).toBe(15);
    expect(rpcNames()).not.toContain("redeem_voucher");
    expect(piUpdate).toHaveBeenCalledWith("pi_1", { amount: 8500, application_fee_amount: 0 });
  });

  it("a balance smaller than the cap is applied in full", async () => {
    authUserId = USER_ID;
    setup({ booking: booking({ user_id: USER_ID }) });
    spendFlags = { credits: true };
    creditBalanceRappen = 400;
    rpcResults.redeem_user_credits = { data: 4, error: null };
    await post();
    expect(rpcCalls.find((c) => c.fn === "redeem_user_credits")!.args.p_amount).toBe(4);
    expect(piUpdate).toHaveBeenCalledWith("pi_1", { amount: 9600, application_fee_amount: 1100 });
  });

  it("spend flags off: nothing is redeemed and the PaymentIntent is not touched", async () => {
    await post({ voucher_code: "GIFT1" });
    expect(rpcNames()).not.toContain("redeem_voucher");
    expect(piUpdate).not.toHaveBeenCalled();
  });

  it("a failed PaymentIntent shrink restores the voucher and reports the original charge", async () => {
    spendFlags = { vouchers: true };
    rpcResults.redeem_voucher = { data: 15, error: null };
    piUpdate.mockRejectedValue(new Error("stripe down"));
    const r = await post({ voucher_code: "GIFT1" });
    expect(rpcNames()).toContain("restore_voucher");
    expect(r.json.amount).toBe(100);
    expect(r.json.voucher_applied).toBe(0);
  });
});

// ---- guards ------------------------------------------------------------------------------
describe("guards before any charge", () => {
  it("never reaches Stripe for an already paid booking or another user's booking", async () => {
    setup({ booking: booking({ payment_status: "paid" }) });
    expect((await post()).status).toBe(409);
    setup({ booking: booking({ user_id: USER_ID }) });
    authUserId = "44444444-4444-4444-8444-444444444444";
    expect((await post()).status).toBe(403);
    expect(piCreate).not.toHaveBeenCalled();
  });
});
