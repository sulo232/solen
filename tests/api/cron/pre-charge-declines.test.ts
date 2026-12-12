// pre-charge: a card decline is the customer's outcome (counted, customer emailed), not a cron
// failure; a non-decline Stripe error is ours (run goes red, no "card declined" email); a run
// where every attempt declines is a config symptom and goes red. Same split as cron/no-show.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

const sendEmail = vi.fn((_p: unknown) => Promise.resolve());
vi.mock("@/lib/email", () => ({ sendEmail: (p: unknown) => sendEmail(p) }));
vi.mock("@/lib/email-templates/booking-notifications", () => ({ paymentFailedNotification: (to: string) => ({ to }) }));
vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_n: string, fn: () => Promise<unknown>) => Response.json(await fn()),
  ALL_DECLINED_SYMPTOM_FLOOR: 5,
}));
vi.mock("@/lib/alert-admin", () => ({ alertAdmin: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/promo/resolve-promo-discount", () => ({
  resolvePromoDiscount: () => Promise.resolve({ promoDiscountRappen: 0, promoCodeApplied: null }),
}));
vi.mock("@/lib/stripe", () => ({ toRappen: (v: number) => Math.round(v * 100), getStripe: () => ({}) }));

type Charge = { status: "failed"; error: string; declined: boolean } | { status: "charged"; paymentIntentId: string; chargedCents: number };
let outcomes: Charge[] = [];
vi.mock("@/lib/bookings/off-session-charge", () => ({ chargeOffSession: () => Promise.resolve(outcomes.shift()) }));

const row = (i: number) => ({
  id: `b${i}`, user_id: "u1", salon_id: "s1", price_paid: 80, promo_code: null,
  stripe_customer_id: "cus_1", stripe_payment_method_id: "pm_1", starts_at: "2026-11-20T10:00:00Z",
  salons: { name: "Salon", stripe_account_id: null }, services: { name_de: "Schnitt" },
});
let rows: ReturnType<typeof row>[] = [];
let readError: { message: string } | null = null;
vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    auth: { admin: { getUserById: () => Promise.resolve({ data: { user: { email: "c@example.ch" } } }) } },
    from: (table: string) => {
      if (table === "bookings") return makeQueryBuilder({ data: readError ? null : rows, error: readError });
      if (table === "profiles") return makeQueryBuilder({ data: { locale: "de" }, error: null });
      return makeQueryBuilder({ data: null, error: null });
    },
  }),
}));

import { GET } from "@/app/api/cron/pre-charge/route";
async function run() {
  const res = await GET(new NextRequest("http://localhost/api/cron/pre-charge", { headers: { authorization: "Bearer secret" } }));
  return (await res.json()) as { errors: string[]; declined: number; failed: number };
}
const decline = (): Charge => ({ status: "failed", error: "Your card was declined.", declined: true });

beforeEach(() => { sendEmail.mockClear(); readError = null; });

describe("pre-charge decline vs failure", () => {
  it("one decline among other bookings: counted, customer emailed, run not red", async () => {
    rows = [row(1)];
    outcomes = [decline()];
    const body = await run();
    expect(body.declined).toBe(1);
    expect(body.errors).toEqual([]);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("non-decline Stripe failure: red, and no 'card declined' email", async () => {
    rows = [row(1)];
    outcomes = [{ status: "failed", error: "Invalid API Key provided", declined: false }];
    const body = await run();
    expect(body.failed).toBe(1);
    expect(body.errors.join(" ")).toContain("Invalid API Key");
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("every one of 5 attempts declines: red as a config symptom", async () => {
    rows = [1, 2, 3, 4, 5].map(row);
    outcomes = rows.map(decline);
    const body = await run();
    expect(body.declined).toBe(5);
    expect(body.errors.join(" ")).toContain("every one of 5");
  });

  it("bookings read fails: red, not a silent empty run", async () => {
    rows = [];
    readError = { message: "db down" };
    const body = await run();
    expect(body.errors.join(" ")).toContain("db down");
  });
});
