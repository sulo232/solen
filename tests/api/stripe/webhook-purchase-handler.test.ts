// tests/api/stripe/webhook-purchase-handler.test.ts
//
// handlePurchasePaid (retail purchase settle + salon_payouts ledger row), handleVoucherPurchase
// (promo voucher activation + voucher_purchases row) and handleSalonVoucherPaid (gift voucher
// remaining_amount finalize). Drives the REAL handlers and the real lib/vat;
// Supabase is a table-aware stub, alertAdmin / refunds / notifications are mocked. No DB, no network.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/alert-admin", () => ({ alertAdmin: vi.fn() }));
vi.mock("@/lib/purchases/issue-purchase-refund", () => ({
  issuePurchaseRefund: vi.fn(() => Promise.resolve()),
  PurchaseRefundError: class extends Error {},
}));
const { sendNotification, sendEmail } = vi.hoisted(() => ({ sendNotification: vi.fn(() => Promise.resolve()), sendEmail: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/notifications", () => ({ sendNotification }));
vi.mock("@/lib/email", () => ({ sendEmail, salonVoucherDeliveryEmail: (to: string) => ({ to }) }));

type R = { data: unknown; error: { message: string } | null };
const ok = (data: unknown = null): R => ({ data, error: null });

// Scripted per-table state; reset in beforeEach.
let salonVat: R;
let commissionSetting: R;
let retailSettled: R[];            // one result per retail_purchases update call
let activated: R;                  // promo_codes CAS result
let giftVoucher: R;                // vouchers select result
let settleBuilders: any[];         // builders handed back by retail_purchases.update
let voucherFinalizeBuilders: any[]; // builders handed back by vouchers.update
let ledger: Map<string, Record<string, unknown>>;
let upsertOptions: unknown[];
let updates: { table: string; values: Record<string, unknown> }[];
let inserts: { table: string; values: Record<string, unknown> }[];
const rpc = vi.fn();

vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    rpc: (...a: unknown[]) => rpc(...a),
    auth: { admin: { getUserById: () => Promise.resolve({ data: { user: { email: "buyer@example.com" } } }) } },
    from: (table: string) => {
      const b = makeQueryBuilder(ok());
      if (table === "salons") return makeQueryBuilder(salonVat);
      if (table === "platform_settings") return makeQueryBuilder(commissionSetting);
      if (table === "profiles") return makeQueryBuilder(ok({ locale: "de" }));
      if (table === "salon_payouts") {
        // Honour onConflict like Postgres: same key overwrites, never a second row.
        b.upsert = vi.fn((row: Record<string, unknown>, opts: { onConflict: string }) => {
          upsertOptions.push(opts);
          ledger.set(String(row[opts.onConflict]), row);
          return Promise.resolve(ok());
        });
        return b;
      }
      if (table === "retail_purchases") {
        b.update = vi.fn((values: Record<string, unknown>) => {
          updates.push({ table, values });
          const u = makeQueryBuilder(retailSettled.shift() ?? ok([]));
          settleBuilders.push(u);
          return u;
        });
        return b;
      }
      if (table === "promo_codes") {
        b.update = vi.fn((values: Record<string, unknown>) => {
          updates.push({ table, values });
          return makeQueryBuilder(activated);
        });
        return b;
      }
      if (table === "vouchers") {
        b.update = vi.fn((values: Record<string, unknown>) => {
          updates.push({ table, values });
          const u = makeQueryBuilder(ok());
          voucherFinalizeBuilders.push(u);
          return u;
        });
        b.maybeSingle = vi.fn(() => Promise.resolve(giftVoucher));
        return b;
      }
      if (table === "voucher_purchases") {
        b.insert = vi.fn((values: Record<string, unknown>) => {
          inserts.push({ table, values });
          return Promise.resolve(ok());
        });
        return b;
      }
      throw new Error(`unexpected table ${table}`);
    },
  }),
}));

import { handlePurchasePaid } from "@/app/api/stripe/webhook/purchase-handler";
import { handleVoucherPurchase } from "@/app/api/stripe/webhook/voucher-handler";
import { handleSalonVoucherPaid } from "@/app/api/stripe/webhook/salon-voucher-handler";

const retailPi = (over: Record<string, unknown> = {}) => ({
  id: "pi_retail_1",
  amount: 3333,
  application_fee_amount: 667,
  metadata: { type: "retail_purchase", salon_id: "salon_1" },
  ...over,
});

beforeEach(() => {
  salonVat = ok({ vat_registered: false, vat_rate: 8.1 });
  commissionSetting = ok({ value: { rate_percent: 12 } });
  retailSettled = [ok([{ id: "rp_1", product_ids: [] }])];
  activated = ok({ id: "promo_1" });
  giftVoucher = ok({ id: "v1", amount: 50, code: "G-1", recipient_email: "r@example.com", expires_at: "2027-01-01", buyer_id: null, salons: { name: "Salon A" } });
  settleBuilders = []; voucherFinalizeBuilders = [];
  ledger = new Map(); upsertOptions = []; updates = []; inserts = [];
  rpc.mockReset(); rpc.mockResolvedValue({ data: true, error: null });
  sendNotification.mockClear(); sendEmail.mockClear();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("handlePurchasePaid: salon_payouts ledger math", () => {
  it("derives commission_percent from application_fee_amount / gross, rounded to 2dp", async () => {
    await handlePurchasePaid(retailPi());
    // 6.67 / 33.33 = 20.0120...% -> 20.01
    expect(ledger.get("pi_retail_1")).toMatchObject({ commission_percent: 20.01 });
  });

  it("rounds gross, commission and net to the cent for 33.33 CHF (net + commission == gross)", async () => {
    await handlePurchasePaid(retailPi());
    // 33.33 * 20.01% = 6.6693 -> 6.67 ; net = 33.33 - 6.67 = 26.66
    expect(ledger.get("pi_retail_1")).toMatchObject({
      gross_amount: 33.33,
      commission_amount: 6.67,
      net_amount: 26.66,
      status: "recorded",
      booking_id: null,
      salon_id: "salon_1",
      stripe_payment_intent_id: "pi_retail_1",
    });
  });

  it("falls back to platform_settings commission when the PI carries no application fee", async () => {
    await handlePurchasePaid(retailPi({ application_fee_amount: 0 }));
    // 12% of 33.33 = 3.9996 -> 4.00 ; net 29.33
    expect(ledger.get("pi_retail_1")).toMatchObject({ commission_percent: 12, commission_amount: 4, net_amount: 29.33 });
  });

  it("falls back to the 15% default when platform_settings has no row", async () => {
    commissionSetting = ok(null);
    await handlePurchasePaid(retailPi({ application_fee_amount: undefined }));
    // 15% of 33.33 = 4.9995 -> 5.00 ; net 28.33
    expect(ledger.get("pi_retail_1")).toMatchObject({ commission_percent: 15, commission_amount: 5, net_amount: 28.33 });
  });

  it("writes no ledger row for a zero amount or when salon_id is missing", async () => {
    await handlePurchasePaid(retailPi({ amount: 0 }));
    await handlePurchasePaid(retailPi({ metadata: { type: "retail_purchase" } }));
    expect(ledger.size).toBe(0);
  });
});

describe("handlePurchasePaid: paid_amount and redelivery", () => {
  it("stores paid_amount in integer Rappen straight from pi.amount, not CHF", async () => {
    await handlePurchasePaid(retailPi());
    expect(updates).toEqual([
      { table: "retail_purchases", values: expect.objectContaining({ status: "paid", paid_amount: 3333, net_amount: 3333, vat_amount: 0, vat_rate: 0 }) },
    ]);
  });

  it("splits VAT out of paid_amount for a registered salon (net + vat == paid)", async () => {
    salonVat = ok({ vat_registered: true, vat_rate: 8.1 });
    await handlePurchasePaid(retailPi());
    const v = updates[0].values as { paid_amount: number; net_amount: number; vat_amount: number; vat_rate: number };
    expect(v).toMatchObject({ paid_amount: 3333, net_amount: 3083, vat_amount: 250, vat_rate: 8.1 });
    expect(v.net_amount + v.vat_amount).toBe(v.paid_amount);
  });

  it("a redelivered event leaves exactly one earnings row, upserted on the PI, and does not decrement stock again", async () => {
    retailSettled = [ok([{ id: "rp_1", product_ids: ["prod_1"] }]), ok([])]; // second delivery: row already paid
    await handlePurchasePaid(retailPi());
    const first = { ...ledger.get("pi_retail_1") };
    await handlePurchasePaid(retailPi());
    expect(upsertOptions).toEqual([{ onConflict: "stripe_payment_intent_id" }, { onConflict: "stripe_payment_intent_id" }]);
    expect(ledger.size).toBe(1);
    expect(ledger.get("pi_retail_1")).toEqual(first);
    expect(rpc).toHaveBeenCalledTimes(1); // stock decremented only on the real pending -> paid flip
  });

  it("the settle update is guarded to pending rows so a refunded row is never overwritten", async () => {
    await handlePurchasePaid(retailPi());
    expect(settleBuilders[0].eq).toHaveBeenCalledWith("stripe_payment_intent_id", "pi_retail_1");
    expect(settleBuilders[0].eq).toHaveBeenCalledWith("status", "pending");
  });

  it("ignores a non-retail PI (returns false, touches nothing)", async () => {
    expect(await handlePurchasePaid({ id: "pi_x", amount: 100, metadata: { type: "booking" } })).toBe(false);
    expect(updates).toHaveLength(0);
    expect(ledger.size).toBe(0);
  });
});

describe("handleVoucherPurchase", () => {
  const voucherPi = (over: Record<string, unknown> = {}) => ({
    id: "pi_v_1",
    amount: 5000,
    metadata: { type: "voucher_purchase", promo_code_id: "promo_1", customer_id: "cust_1", voucher_code: "GIFT-1", is_gift: "false" },
    ...over,
  });

  it("records amount_paid as the face value in CHF and activates the code", async () => {
    expect(await handleVoucherPurchase(voucherPi())).toBe(true);
    expect(updates).toEqual([{ table: "promo_codes", values: { is_active: true } }]);
    expect(inserts).toEqual([
      { table: "voucher_purchases", values: expect.objectContaining({ amount_paid: 50, stripe_payment_intent_id: "pi_v_1", promo_code_id: "promo_1", customer_id: "cust_1" }) },
    ]);
    expect(inserts[0].values).not.toHaveProperty("remaining_amount");
  });

  it("a redelivery (code already active) inserts no second purchase row and sends no second email", async () => {
    activated = ok(null);
    expect(await handleVoucherPurchase(voucherPi())).toBe(true);
    expect(inserts).toHaveLength(0);
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("ignores other PI types and skips when metadata is incomplete", async () => {
    expect(await handleVoucherPurchase({ id: "p", amount: 1, metadata: { type: "retail_purchase" } })).toBe(false);
    expect(await handleVoucherPurchase(voucherPi({ metadata: { type: "voucher_purchase" } }))).toBe(true);
    expect(inserts).toHaveLength(0);
  });
});

describe("handleSalonVoucherPaid", () => {
  const giftPi = { id: "pi_g_1", amount: 5000, metadata: { type: "voucher" } };

  it("sets remaining_amount to the face value (CHF, not Rappen) once, guarded to a still-NULL row of that voucher", async () => {
    expect(await handleSalonVoucherPaid(giftPi)).toBe(true);
    expect(updates).toEqual([{ table: "vouchers", values: { remaining_amount: 50 } }]);
    expect(voucherFinalizeBuilders[0].eq).toHaveBeenCalledWith("id", "v1");
    expect(voucherFinalizeBuilders[0].is).toHaveBeenCalledWith("remaining_amount", null);
  });

  it("emails the recipient, and a failing email does not fail the finalize", async () => {
    sendEmail.mockRejectedValueOnce(new Error("smtp down"));
    expect(await handleSalonVoucherPaid(giftPi)).toBe(true);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(updates).toHaveLength(1);
  });

  it("owns the PI but changes nothing when no voucher row exists; ignores other types", async () => {
    giftVoucher = ok(null);
    expect(await handleSalonVoucherPaid(giftPi)).toBe(true);
    expect(updates).toHaveLength(0);
    expect(await handleSalonVoucherPaid({ id: "x", amount: 1, metadata: { type: "retail_purchase" } })).toBe(false);
  });
});
