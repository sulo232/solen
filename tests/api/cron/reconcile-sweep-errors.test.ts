// The reconcile cron's stale refund_pending_at sweep: a failed read, a failed Stripe refund
// lookup, or a failed booking write means the sweep did not finish, so it must reach `errors`
// (withCronRun turns that red) instead of only a console line next to a green run.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_name: string, fn: () => Promise<unknown>) => Response.json(await fn()),
}));

const STALE = {
  id: "b1",
  payment_intent_id: "pi_1",
  paid_amount: 12000,
  refunded_amount: 12000,
  payment_status: "refunded",
  refund_pending_at: "2026-11-17T08:00:00Z",
};
let readResult: { data: unknown; error: { message: string } | null } = { data: [STALE], error: null };
let writeResult: { data: unknown; error: { message: string } | null } = { data: { id: "b1" }, error: null };
let sweepRefunds: () => Promise<{ data: { status: string; amount: number }[] }> = () =>
  Promise.resolve({ data: [{ status: "succeeded", amount: 12000 }] });

vi.mock("@/lib/stripe", () => ({
  getStripe: () => ({
    charges: { list: () => Promise.resolve({ data: [], has_more: false }) },
    refunds: {
      list: (p: { payment_intent?: string }) =>
        p.payment_intent ? sweepRefunds() : Promise.resolve({ data: [], has_more: false }),
    },
  }),
}));
vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: () => {
      const b = makeQueryBuilder(readResult);
      b.update = vi.fn(() => makeQueryBuilder(writeResult));
      return b;
    },
  }),
}));

import { GET } from "@/app/api/cron/reconcile/route";

async function run() {
  const res = await GET(new NextRequest("http://localhost/api/cron/reconcile", { headers: { authorization: "Bearer secret" } }));
  return (await res.json()) as { errors: string[]; staleRefundSweep: Record<string, number> };
}

beforeEach(() => {
  readResult = { data: [STALE], error: null };
  writeResult = { data: { id: "b1" }, error: null };
  sweepRefunds = () => Promise.resolve({ data: [{ status: "succeeded", amount: 12000 }] });
});

describe("reconcile stale refund sweep errors", () => {
  it("control: Stripe confirms, marker cleared, no errors", async () => {
    const body = await run();
    expect(body.errors).toEqual([]);
    expect(body.staleRefundSweep.cleared).toBe(1);
  });

  it("stale-marker read fails: reported, not a silent 0 checked", async () => {
    readResult = { data: null, error: { message: "db down" } };
    const body = await run();
    expect(body.errors.join(" ")).toContain("db down");
  });

  it("Stripe refund lookup fails: reported", async () => {
    sweepRefunds = () => Promise.reject(new Error("stripe down"));
    const body = await run();
    expect(body.errors.join(" ")).toContain("stripe down");
    expect(body.staleRefundSweep.skipped).toBe(1);
  });

  it("clearing the confirmed marker fails: reported", async () => {
    writeResult = { data: null, error: { message: "clear denied" } };
    const body = await run();
    expect(body.errors.join(" ")).toContain("clear denied");
  });

  it("correcting a phantom refund fails: reported", async () => {
    sweepRefunds = () => Promise.resolve({ data: [] });
    writeResult = { data: null, error: { message: "update denied" } };
    const body = await run();
    expect(body.errors.join(" ")).toContain("update denied");
  });
});
