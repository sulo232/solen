// POST /api/vouchers/confirm must not claim success/email: the webhook finalizes the voucher.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/ratelimit", () => ({
  applyRateLimit: vi.fn(() => Promise.resolve(null)), generalLimiter: {}, getClientIp: () => "1.1.1.1",
}));
vi.mock("@/lib/stripe", () => ({
  getStripe: () => ({ paymentIntents: { retrieve: () => Promise.resolve({ status: "succeeded" }) } }),
}));

const VID = "11111111-1111-4111-8111-111111111111";
let voucher: Record<string, unknown>;
let updates: number;

vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: () => Promise.resolve({
    from: () => {
      const b = makeQueryBuilder({ data: voucher, error: null });
      // Buyer session: RLS makes every update match 0 rows with no error.
      b.update = vi.fn(() => { updates++; return makeQueryBuilder({ data: [], error: null }); });
      return b;
    },
  }),
}));

import { POST } from "@/app/api/vouchers/confirm/route";
const post = () => POST(new NextRequest("http://localhost/api/vouchers/confirm", {
  method: "POST", body: JSON.stringify({ payment_intent_id: "pi_1", voucher_id: VID }),
}));

beforeEach(() => { updates = 0; voucher = { id: VID, code: "ABC", amount: 50, remaining_amount: null, stripe_payment_intent_id: "pi_1" }; });

describe("vouchers/confirm", () => {
  it("not yet finalized by the webhook: no success, no email claim, no session-client write", async () => {
    const res = await post();
    const body = await res.json();
    expect(body.success).not.toBe(true);
    expect(JSON.stringify(body)).not.toMatch(/email/i);
    expect(body.voucher_code).toBeUndefined();
    expect(updates).toBe(0);
  });

  it("contrast: finalized by the webhook: success with the code, still no email claim", async () => {
    voucher.remaining_amount = 50;
    const res = await post();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toEqual({ success: true, voucher_code: "ABC" });
  });
});
