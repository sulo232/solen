// cron/reconcile: a failed DB read while checking a charge or refund is an incomplete check
// (errors → red run), never a false "missing_*" mismatch or a silent skip.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_name: string, fn: () => Promise<unknown>) => Response.json(await fn()),
}));

const ok = (data: unknown) => ({ data, error: null });
const fail = { data: null, error: { message: "boom" } };
// Per-table results for the charge/refund lookups; the stale-sweep bookings read is keyed apart.
let tables: Record<string, { data: unknown; error: { message: string } | null }> = {};
const charge = (id: string, type: string | undefined, bookingId?: string, refunded = 0) => ({
  id, amount_captured: 5000, amount_refunded: refunded,
  payment_intent: { id: `pi_${id}`, metadata: { ...(type ? { type } : {}), ...(bookingId ? { booking_id: bookingId } : {}) } },
});
let charges: unknown[] = [];
let refunds: unknown[] = [];

vi.mock("@/lib/stripe", () => ({
  getStripe: () => ({
    charges: { list: () => Promise.resolve({ data: charges, has_more: false }) },
    refunds: { list: () => Promise.resolve({ data: refunds, has_more: false }) },
  }),
}));
vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: (t: string) => {
      const b = makeQueryBuilder(tables[t] ?? ok(null));
      // The stale refund_pending_at sweep filters with .not(); give it an empty, healthy read.
      b.not = vi.fn(() => makeQueryBuilder(ok([])));
      return b;
    },
  }),
}));

import { GET } from "@/app/api/cron/reconcile/route";

async function run() {
  const res = await GET(new NextRequest("http://localhost/api/cron/reconcile", { headers: { authorization: "Bearer secret" } }));
  return (await res.json()) as { errors: string[]; mismatches: { kind: string }[] };
}

const BOOKING = { id: "b1", paid_amount: 5000, refunded_amount: 0, status: "completed", payment_status: "paid", payment_intent_id: "pi_c3" };

beforeEach(() => {
  charges = [charge("c1", "gift_card"), charge("c2", "retail_purchase"), charge("c3", undefined, "b1", 1000)];
  refunds = [{ id: "re_1", amount: 1000, payment_intent: "pi_c3" }];
  tables = {
    gift_cards: ok({ id: "g1", is_active: true }),
    retail_purchases: ok({ id: "r1", paid_amount: 5000, refunded_amount: 0 }),
    bookings: ok({ ...BOOKING, refunded_amount: 1000 }),
    salon_payouts: ok({ id: "p1" }),
  };
});

describe("reconcile per-row read errors", () => {
  it("control: healthy reads give no errors and no mismatches", async () => {
    const out = await run();
    expect(out.errors).toEqual([]);
    expect(out.mismatches).toEqual([]);
  });

  it.each([
    ["gift_cards", "charge c1: gift_cards read failed: boom"],
    ["retail_purchases", "charge c2: retail_purchases read failed: boom"],
    ["salon_payouts", "charge c3: salon_payouts read failed: boom"],
  ])("a failed %s read is an error, not a mismatch", async (table, msg) => {
    tables[table] = fail;
    const out = await run();
    expect(out.errors).toEqual([msg]);
    expect(out.mismatches).toEqual([]);
  });

  it("a failed bookings read flags both the charge and the refund check, with no false mismatch", async () => {
    tables.bookings = fail;
    const out = await run();
    expect(out.errors).toEqual(["charge c3: bookings read failed: boom", "refund re_1: bookings read failed: boom"]);
    expect(out.mismatches).toEqual([]);
  });

  it("real drift still reports as a mismatch", async () => {
    tables.gift_cards = ok(null);
    tables.salon_payouts = ok(null);
    const out = await run();
    expect(out.errors).toEqual([]);
    expect(out.mismatches.map((m) => m.kind).sort()).toEqual(["missing_payout", "missing_purchase"]);
  });
});
