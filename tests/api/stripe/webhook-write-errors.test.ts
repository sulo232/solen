// tests/api/stripe/webhook-write-errors.test.ts
//
// A DB write whose { error } was ignored made the webhook return 200 and keep the
// processed_webhook_events claim: Stripe never retried, so a charged customer's booking
// stayed pending (payment_intent.succeeded) and card_saved / accepts_online_payment
// state was lost. These tests prove a failing write now releases the claim and
// returns 500, and that the success path still returns 200 and keeps the claim.
// Table-keyed fake (not the ordered makeDbStub) because the handler's later reads
// make the call order incidental.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const constructEventMock = vi.fn();
vi.mock("@/lib/stripe", () => ({
  stripe: { webhooks: { constructEvent: (...args: unknown[]) => constructEventMock(...args) } },
  getStripe: () => ({ webhooks: { constructEvent: (...args: unknown[]) => constructEventMock(...args) } }),
}));

type Op = { table: string; op: string; patch?: unknown; filters: [string, unknown[]][] };
let ops: Op[];
// Table whose update() resolves to a DB error; everything else resolves ok.
let failingUpdateTable: string | null;
let dbStub: any;

function makeBuilder(table: string) {
  let op = "select";
  let patch: unknown;
  let rec: Op | undefined;
  const result = () => ({
    data: table === "bookings" && op === "update" ? [{ id: "b1", user_id: null, referral_code: null, promo_code: null }] : null,
    error: op === "update" && table === failingUpdateTable ? { message: "statement timeout" } : null,
  });
  const builder: any = new Proxy({}, {
    get(_t, prop: string) {
      if (prop === "then") {
        return (ok: any, bad: any) => Promise.resolve(result()).then(ok, bad);
      }
      return (...args: unknown[]) => {
        if (["insert", "update", "delete", "upsert"].includes(prop)) {
          op = prop;
          patch = args[0];
          rec = { table, op, patch, filters: [] };
          ops.push(rec);
        } else if (rec && ["eq", "in", "neq"].includes(prop)) rec.filters.push([prop, args]);
        if (prop === "single" || prop === "maybeSingle") return Promise.resolve(result());
        return builder;
      };
    },
  });
  return builder;
}

vi.mock("@/lib/supabase", () => ({ createAdminSupabaseClient: () => dbStub }));
vi.mock("@/lib/env", () => ({
  getServerEnv: () => ({ STRIPE_WEBHOOK_SECRET: "whsec_test", ADMIN_EMAIL: undefined }),
}));
vi.mock("@/lib/error-report", () => ({ reportError: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(() => Promise.resolve()), bookingConfirmation: vi.fn() }));
vi.mock("@/lib/posthog-server", () => ({ trackServerEvent: vi.fn() }));

import { POST } from "@/app/api/stripe/webhook/route";

const req = () =>
  new NextRequest("https://solen.ch/api/stripe/webhook", {
    method: "POST",
    headers: { "stripe-signature": "t=1,v1=fake" },
    body: "{}",
  });

const claimDeleted = () => ops.some((o) => o.table === "processed_webhook_events" && o.op === "delete");

const bookingPaid = {
  id: "evt_pay_1",
  type: "payment_intent.succeeded",
  data: { object: { id: "pi_1", amount: 5000, metadata: { type: "booking", booking_id: "b1" } } },
};

beforeEach(() => {
  constructEventMock.mockReset();
  ops = [];
  failingUpdateTable = null;
  dbStub = {
    from: vi.fn((table: string) => makeBuilder(table)),
    rpc: vi.fn(() => Promise.resolve({ data: null, error: null })),
    auth: { admin: { getUserById: vi.fn(() => Promise.resolve({ data: null })) } },
  };
});

describe("webhook write errors release the claim", () => {
  it("payment_intent.succeeded: confirm-update error returns 500 and deletes the claim", async () => {
    failingUpdateTable = "bookings";
    constructEventMock.mockReturnValue(bookingPaid);
    const res = await POST(req());
    expect(res.status).toBe(500);
    expect(claimDeleted()).toBe(true);
  });

  it("payment_intent.succeeded: success still returns 200 and keeps the claim", async () => {
    constructEventMock.mockReturnValue(bookingPaid);
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect(claimDeleted()).toBe(false);
    expect(ops.some((o) => o.table === "bookings" && o.op === "update")).toBe(true);
  });

  it("deposit_held write error returns 500 and deletes the claim", async () => {
    failingUpdateTable = "bookings";
    constructEventMock.mockReturnValue({
      id: "evt_dep_1",
      type: "payment_intent.succeeded",
      data: { object: { id: "pi_2", amount: 1000, metadata: { type: "deposit", booking_id: "b1" } } },
    });
    const res = await POST(req());
    expect(res.status).toBe(500);
    expect(claimDeleted()).toBe(true);
  });

  // The stub cannot evaluate filters, so replay the recorded eq/in/neq filters against a row.
  const matches = (o: Op, row: Record<string, unknown>) =>
    o.filters.every(([f, [col, val]]) => (f === "eq" ? row[col as string] === val : f === "in" ? (val as unknown[]).includes(row[col as string]) : row[col as string] !== val));
  const depositHeldWrite = () => ops.find((o) => o.table === "bookings" && o.op === "update" && (o.patch as any).payment_status === "deposit_held")!;

  it("deposit_held branch never overwrites a paid (or any later-state) booking", async () => {
    constructEventMock.mockReturnValue({
      id: "evt_dep_2",
      type: "payment_intent.succeeded",
      data: { object: { id: "pi_2", amount: 1000, metadata: { type: "deposit", booking_id: "b1" } } },
    });
    expect((await POST(req())).status).toBe(200);
    const w = depositHeldWrite();
    expect(w.filters).toContainEqual(["eq", ["payment_intent_id", "pi_2"]]);
    for (const later of ["paid", "refunded", "partially_refunded", "disputed", "deposit_held"]) {
      expect(matches(w, { payment_intent_id: "pi_2", payment_status: later })).toBe(false);
    }
  });

  it("deposit_held branch still advances a pre-payment booking to deposit_held", async () => {
    constructEventMock.mockReturnValue({
      id: "evt_dep_3",
      type: "payment_intent.succeeded",
      data: { object: { id: "pi_2", amount: 1000, metadata: { type: "deposit", booking_id: "b1" } } },
    });
    expect((await POST(req())).status).toBe(200);
    const w = depositHeldWrite();
    for (const pre of ["pending", "none", "card_saved"]) {
      expect(matches(w, { payment_intent_id: "pi_2", payment_status: pre })).toBe(true);
    }
  });

  it("setup_intent.succeeded: card_saved write error returns 500 and deletes the claim; success keeps it", async () => {
    const event = {
      id: "evt_si_1",
      type: "setup_intent.succeeded",
      data: { object: { id: "seti_1", customer: "cus_1", payment_method: "pm_1", metadata: { booking_id: "b1" } } },
    };
    constructEventMock.mockReturnValue(event);
    failingUpdateTable = "bookings";
    let res = await POST(req());
    expect(res.status).toBe(500);
    expect(claimDeleted()).toBe(true);

    ops = [];
    failingUpdateTable = null;
    res = await POST(req());
    expect(res.status).toBe(200);
    expect(claimDeleted()).toBe(false);
  });

  it.each([
    ["account.updated (enabled)", "account.updated", { id: "acct_1", charges_enabled: true }],
    ["account.updated (restricted)", "account.updated", { id: "acct_1", charges_enabled: false }],
    ["account.application.deauthorized", "account.application.deauthorized", { id: "acct_1" }],
  ])("%s: salons write error returns 500 and deletes the claim; success keeps it", async (_n, type, object) => {
    constructEventMock.mockReturnValue({ id: "evt_acct_1", type, data: { object } });
    failingUpdateTable = "salons";
    let res = await POST(req());
    expect(res.status).toBe(500);
    expect(claimDeleted()).toBe(true);

    ops = [];
    failingUpdateTable = null;
    res = await POST(req());
    expect(res.status).toBe(200);
    expect(claimDeleted()).toBe(false);
  });
});
