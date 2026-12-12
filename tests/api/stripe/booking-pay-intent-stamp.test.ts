// tests/api/stripe/booking-pay-intent-stamp.test.ts
//
// POST /api/stripe/booking-pay-intent stamps payment_intent_id onto the booking after creating
// the PaymentIntent. That write's { error } used to be ignored: the client_secret was returned,
// the customer paid, the webhook's .eq("payment_intent_id") confirm matched 0 rows and
// abandon-sweep cancelled the booking, leaving a charge with no booking. A failed stamp must now
// cancel the PI, undo every reservation/redemption keyed to it, and return 500 without a
// client_secret; the success path is unchanged. A retry that gets the cancelled PI back from
// Stripe's idempotency cache must never be handed its dead client_secret.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createHash } from "node:crypto";

vi.mock("@/lib/feature-flags", () => ({ checkFeatureEnabled: vi.fn(() => Promise.resolve(null)) }));
vi.mock("@/lib/ratelimit", () => ({
  applyRateLimit: vi.fn(() => Promise.resolve(null)),
  paymentLimiter: {},
  getClientIp: vi.fn(() => "127.0.0.1"),
}));

const { piCreate, piCancel, piUpdate, piRetrieve } = vi.hoisted(() => ({ piCreate: vi.fn(), piCancel: vi.fn(), piUpdate: vi.fn(), piRetrieve: vi.fn() }));
// Real cap/perks maths is covered by booking-pay-intent.test.ts; here they are fixed so one request
// can reserve a promo + member discount and redeem credits + a voucher together.
let memberDiscountOn = false;
vi.mock("@/lib/credits/redeem", () => ({
  isMoneySpendFlagEnabled: () => Promise.resolve(true),
  getAvailableCreditRappen: () => Promise.resolve(1000),
  capStoredValueRappen: () => 100,
}));
vi.mock("@/lib/loyalty/perks", () => ({
  getCurrentTier: () => Promise.resolve("gold"),
  tierAtLeast: () => true,
  resolveMemberDiscount: (a: { amountRappen: number; commissionRappen: number }) =>
    Promise.resolve(
      memberDiscountOn
        ? { discountRappen: 100, appliedTier: "gold", customerChargeRappen: a.amountRappen - 100, applicationFeeRappen: a.commissionRappen - 100 }
        : { discountRappen: 0, appliedTier: null },
    ),
}));

vi.mock("@/lib/stripe", () => ({
  toRappen: (chf: number) => Math.round(chf * 100),
  stripe: { paymentIntents: { create: piCreate, cancel: piCancel, update: piUpdate, retrieve: piRetrieve }, customers: { create: vi.fn(() => Promise.resolve({ id: "cus_1" })) } },
}));

let stampError: { message: string } | null;
let stampMiss: boolean;
let currentRow: Record<string, unknown> | null | undefined;
let currentReadError: { message: string } | null;
let bookingRow: Record<string, unknown>;
let tableData: Record<string, unknown>;
const baseTableData = (): Record<string, unknown> => ({
  salons: { name: "Salon", stripe_account_id: "acct_1", accepts_online_payment: true, payment_mode: "prepay", deposit_percent: 20, member_commission_waiver_rate: 0.02 },
  services: { price: 50, salon_id: "salon-1", is_active: true, name_de: "Schnitt", name_en: "Cut", name_fr: "Coupe", name_it: "Taglio" },
  platform_settings: { value: { rate_percent: 10 } },
});
let authUserId: string | null;
let rpcCalls: { fn: string; args: Record<string, unknown> }[];
const writes: { table: string; patch: unknown }[] = [];

const dbStub = {
  from: vi.fn((table: string) => {
    let isWrite = false;
    const builder: any = {
      select: () => builder,
      eq: () => builder,
      is: () => builder,
      update: (patch: unknown) => {
        isWrite = true;
        writes.push({ table, patch });
        return builder;
      },
      single: () => Promise.resolve({ data: table === "bookings" ? bookingRow : tableData[table] ?? null, error: null }),
      maybeSingle: () => Promise.resolve(table === "bookings"
        ? isWrite ? { data: stampError || stampMiss ? null : { id: bookingRow.id }, error: stampError }
          : { data: currentRow === undefined ? bookingRow : currentRow, error: currentReadError }
        : { data: tableData[table] ?? null, error: null }),
      then: (ok: any, bad: any) =>
        Promise.resolve({ data: null, error: isWrite && table === "bookings" ? stampError : null }).then(ok, bad),
    };
    return builder;
  }),
  rpc: vi.fn((fn: string, args: Record<string, unknown>) => {
    rpcCalls.push({ fn, args });
    // reserve_promo_use -> reserved; redeem_* -> CHF 1.00 applied; everything else: ok, no data.
    const data = fn === "reserve_promo_use" ? true : fn === "redeem_user_credits" || fn === "redeem_voucher" ? 1 : null;
    return Promise.resolve({ data, error: null });
  }),
};
vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: async () => ({ auth: { getUser: async () => ({ data: { user: authUserId ? { id: authUserId } : null } }) } }),
  createAdminSupabaseClient: () => dbStub,
}));

import { POST } from "@/app/api/stripe/booking-pay-intent/route";

const BOOKING_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const GUEST_TOKEN = "guest-fixture-token";
const req = (extra: Record<string, unknown> = {}) =>
  new NextRequest("https://solen.ch/api/stripe/booking-pay-intent", {
    method: "POST",
    body: JSON.stringify({ booking_id: BOOKING_ID, access_token: GUEST_TOKEN, ...extra }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  writes.length = 0;
  rpcCalls = [];
  authUserId = null;
  memberDiscountOn = false;
  tableData = baseTableData();
  stampError = null;
  stampMiss = false; currentRow = undefined; currentReadError = null;
  bookingRow = {
    id: BOOKING_ID, user_id: null, salon_id: "salon-1", service_id: "svc-1", slot_id: null,
    starts_at: "2026-12-01T10:00:00Z", staff_member_id: null, status: "pending", payment_status: "none",
    payment_intent_id: null, guest_email: "g@example.com", guest_name: "Guest", extras_addons: null,
    access_token_hash: createHash("sha256").update(GUEST_TOKEN).digest("hex"), access_token_expires_at: "2099-01-01T00:00:00Z",
    promo_code: null, bundle_id: null,
  };
  piCreate.mockResolvedValue({
    id: "pi_new", status: "requires_payment_method", amount: 5000, application_fee_amount: 500,
    client_secret: "pi_new_secret", metadata: {},
  });
  piCancel.mockResolvedValue({ id: "pi_new", status: "canceled" });
  piRetrieve.mockResolvedValue({ status: "requires_payment_method" });
});

describe("booking-pay-intent payment_intent_id stamp", () => {
  it("a concurrent identical live stamp returns the same intent without canceling", async () => {
    stampMiss = true;
    currentRow = { ...bookingRow, payment_intent_id: "pi_new" };
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect((await res.json()).payment_intent_id).toBe("pi_new");
    expect(piCancel).not.toHaveBeenCalled();
  });

  it("a canceled booking with the same pointer never returns its secret", async () => {
    stampMiss = true;
    currentRow = { ...bookingRow, status: "cancelled", payment_intent_id: "pi_new" };
    const res = await POST(req());
    expect(res.status).toBe(500); expect((await res.json()).client_secret).toBeUndefined();
    expect(piCancel).toHaveBeenCalledWith("pi_new");
  });

  it("an uncertain reread never cancels a potentially live concurrent intent", async () => {
    stampMiss = true; currentReadError = { message: "read failed" };
    const res = await POST(req());
    expect(res.status).toBe(500); expect((await res.json()).client_secret).toBeUndefined();
    expect(piCancel).not.toHaveBeenCalled();
  });

  it("a different booking pointer is a lost stamp and cancels the new intent", async () => {
    stampMiss = true; currentRow = { ...bookingRow, payment_intent_id: "pi_other" };
    const res = await POST(req());
    expect(res.status).toBe(500); expect(piCancel).toHaveBeenCalledWith("pi_new");
  });
  it("stamp error: cancels the just-created PaymentIntent and returns 500 without client_secret", async () => {
    stampError = { message: "statement timeout" };
    const res = await POST(req());
    const json = await res.json();
    expect(res.status).toBe(500);
    expect(json.client_secret).toBeUndefined();
    expect(JSON.stringify(json)).not.toContain("pi_new_secret");
    expect(piCancel).toHaveBeenCalledWith("pi_new");
  });

  it("stamp error and the cancel also fails: still 500 without client_secret (cancel failure is logged, not thrown)", async () => {
    stampError = { message: "statement timeout" };
    piCancel.mockRejectedValue(new Error("stripe down"));
    const res = await POST(req());
    expect(res.status).toBe(500);
    expect((await res.json()).client_secret).toBeUndefined();
  });

  it("stamp error on a replay whose live pointer is confirmed: returns the same PI and never cancels", async () => {
    stampError = { message: "statement timeout" };
    bookingRow.payment_intent_id = "pi_new";
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect(piCancel).not.toHaveBeenCalled();
  });

  it("success: stamps the PI id, returns 200 with client_secret and never cancels", async () => {
    const res = await POST(req());
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.client_secret).toBe("pi_new_secret");
    expect(piCancel).not.toHaveBeenCalled();
    expect(writes).toContainEqual({ table: "bookings", patch: expect.objectContaining({ payment_intent_id: "pi_new" }) });
  });
});

// A logged-in booking carrying a promo, a member discount, credits and a voucher at once. The PI mock
// echoes the create params (amount, fee, metadata) so the route's replay reconciliation stays quiet
// and the only release/restore RPCs left are the ones the stamp-failure undo makes.
function allReservations() {
  authUserId = USER_ID;
  memberDiscountOn = true;
  bookingRow = { ...bookingRow, user_id: USER_ID, promo_code: "save10" };
  tableData.profiles = { locale: "de", stripe_customer_id: "cus_1", display_name: "U", email: "u@example.ch" };
  tableData.promo_codes = {
    id: "p1", code: "SAVE10", discount_type: "percent", discount_value: 10, min_booking_amount: 0, max_uses: null,
    current_uses: 0, salon_id: null, valid_from: null, valid_until: null, is_active: true, min_tier: null,
  };
  piCreate.mockImplementation((p: any) =>
    Promise.resolve({
      id: "pi_new", status: "requires_payment_method", amount: p.amount, application_fee_amount: p.application_fee_amount,
      client_secret: "pi_new_secret", metadata: p.metadata,
    }),
  );
  piUpdate.mockResolvedValue({});
}
const names = () => rpcCalls.map((c) => c.fn);
const UNDO = ["release_promo_use", "release_member_discount", "restore_user_credits", "restore_voucher"];

describe("stamp failure undoes every reservation and redemption keyed to the cancelled PI", () => {
  it("promo + member discount + credits + voucher: each is released/restored against this booking / PI", async () => {
    allReservations();
    stampError = { message: "statement timeout" };
    const res = await POST(req({ voucher_code: "gift1" }));
    expect(res.status).toBe(500);
    // Guard against a vacuous pass: all four were really taken before the failure.
    expect(names()).toEqual(expect.arrayContaining(["reserve_promo_use", "redeem_user_credits", "redeem_voucher"]));
    expect(piCancel).toHaveBeenCalledWith("pi_new");
    expect(rpcCalls).toContainEqual({ fn: "release_promo_use", args: { p_booking: BOOKING_ID } });
    expect(rpcCalls).toContainEqual({ fn: "release_member_discount", args: { p_booking: BOOKING_ID } });
    expect(rpcCalls).toContainEqual({ fn: "restore_user_credits", args: { p_pi: "pi_new" } });
    expect(rpcCalls).toContainEqual({ fn: "restore_voucher", args: { p_pi: "pi_new" } });
    expect(names().filter((n) => UNDO.includes(n))).toHaveLength(4); // each exactly once
  });

  it("replay of the PI the booking already points at: no undo RPC and no cancel", async () => {
    allReservations();
    stampError = { message: "statement timeout" };
    bookingRow.payment_intent_id = "pi_new";
    const res = await POST(req({ voucher_code: "gift1" }));
    expect(res.status).toBe(200);
    expect(piCancel).not.toHaveBeenCalled();
    expect(names().filter((n) => UNDO.includes(n))).toEqual([]);
  });

  it("success: no undo RPC and no cancel, secret returned", async () => {
    allReservations();
    const res = await POST(req({ voucher_code: "gift1" }));
    expect(res.status).toBe(200);
    expect((await res.json()).client_secret).toBe("pi_new_secret");
    expect(piCancel).not.toHaveBeenCalled();
    expect(names().filter((n) => UNDO.includes(n))).toEqual([]);
  });
});

describe("a cancelled PaymentIntent is never handed out", () => {
  const dead = { id: "pi_dead", status: "requires_payment_method", amount: 5000, application_fee_amount: 500, client_secret: "pi_dead_secret", metadata: {} };

  it("idempotency cache returns the cancelled PI: a fresh PI is created under a different key and its secret is returned", async () => {
    piCreate.mockResolvedValueOnce(dead); // replayed original response; live state is cancelled
    piRetrieve.mockImplementation((id: string) => Promise.resolve({ status: id === "pi_dead" ? "canceled" : "requires_payment_method" }));
    const res = await POST(req());
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.client_secret).toBe("pi_new_secret");
    expect(json.payment_intent_id).toBe("pi_new");
    expect(piCreate).toHaveBeenCalledTimes(2);
    const [k1, k2] = piCreate.mock.calls.map((c) => c[1].idempotencyKey);
    expect(k2).not.toBe(k1);
    expect(writes).toContainEqual({ table: "bookings", patch: expect.objectContaining({ payment_intent_id: "pi_new" }) });
  });

  it("the retry key is deterministic, so a double-click of the retry still dedupes", async () => {
    piRetrieve.mockImplementation((id: string) => Promise.resolve({ status: id === "pi_dead" ? "canceled" : "requires_payment_method" }));
    piCreate.mockResolvedValueOnce(dead);
    await POST(req());
    piCreate.mockResolvedValueOnce(dead);
    await POST(req());
    const keys = piCreate.mock.calls.map((c) => c[1].idempotencyKey);
    expect(keys[1]).toBe(keys[3]);
  });

  it("create itself returns status canceled on every attempt: 500, no secret, reservations released", async () => {
    allReservations();
    piCreate.mockResolvedValue({ ...dead, status: "canceled" });
    const res = await POST(req());
    const json = await res.json();
    expect(res.status).toBe(500);
    expect(json.client_secret).toBeUndefined();
    expect(JSON.stringify(json)).not.toContain("pi_dead_secret");
    expect(piCreate).toHaveBeenCalledTimes(3);
    expect(names()).toContain("release_promo_use");
    expect(names()).toContain("release_member_discount");
  });

  it("contrast: a live PI is created once, re-read once, and its secret returned", async () => {
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect((await res.json()).client_secret).toBe("pi_new_secret");
    expect(piCreate).toHaveBeenCalledTimes(1);
  });
});
