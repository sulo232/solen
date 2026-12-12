// no-show cron: a failed no_show_count read must not overwrite the customer's counter with 1.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_name: string, fn: () => Promise<unknown>) => Response.json(await fn()),
  ALL_DECLINED_SYMPTOM_FLOOR: 5,
}));
vi.mock("@/lib/stripe", () => ({ toRappen: (v: number) => Math.round(v * 100) }));
vi.mock("@/lib/bookings/charge-fee", () => ({ chargeFee: vi.fn(), FeeError: class extends Error {} }));
vi.mock("@/lib/email", () => ({ sendFeePaymentIssueEmail: vi.fn() }));
vi.mock("@/lib/audit", () => ({ logAuditEvent: vi.fn() }));

const booking = {
  id: "b1", user_id: "u1", salon_id: "s1", payment_intent_id: null, paid_amount: 5000, price_paid: 50,
  stripe_customer_id: null, stripe_payment_method_id: null, fee_charge_status: null, policy_snapshot: { no_show_fee_type: null, no_show_fee_value: 0 },
  status: "confirmed", starts_at: "2026-11-20T10:00:00Z", guest_email: null, salons: null, services: null, profiles: { locale: "de" },
};
let countRead: { data: unknown; error: { message: string } | null };
let profileWrites: unknown[];
vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      if (table === "bookings") {
        const b = makeQueryBuilder({ data: [booking], error: null });
        b.update = vi.fn(() => makeQueryBuilder({ data: [{ id: "b1" }], error: null }));
        return b;
      }
      const p = makeQueryBuilder(countRead);
      p.update = vi.fn((v: unknown) => { profileWrites.push(v); return makeQueryBuilder({ data: null, error: null }); });
      return p;
    },
  }),
}));

import { GET } from "@/app/api/cron/no-show/route";
const run = async () => (await GET(new NextRequest("http://localhost/api/cron/no-show", { headers: { authorization: "Bearer secret" } }))).json();

beforeEach(() => { profileWrites = []; });

describe("no-show counter", () => {
  it("control: increments the stored count", async () => {
    countRead = { data: { no_show_count: 2 }, error: null };
    const body = await run();
    expect(profileWrites).toEqual([{ no_show_count: 3 }]);
    expect(body.errors).toEqual([]);
    expect(body.processed).toBe(1);
  });

  it("read error: leaves the counter alone and reports it", async () => {
    countRead = { data: null, error: { message: "read boom" } };
    const body = await run();
    expect(profileWrites).toEqual([]);
    expect(body.errors.join(" ")).toContain("read boom");
    expect(body.processed).toBe(1); // the booking itself was still marked no_show
  });

  it("guest booking: a failed profile read is not an error", async () => {
    booking.user_id = null as unknown as string;
    countRead = { data: null, error: { message: "invalid input syntax for type uuid" } };
    try {
      const body = await run();
      expect(body.errors).toEqual([]);
    } finally {
      booking.user_id = "u1";
    }
  });
});
