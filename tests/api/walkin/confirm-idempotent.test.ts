// tests/api/walkin/confirm-idempotent.test.ts
//
// POST /api/walkin/confirm retry safety after Stripe authorised the hold. Drives the REAL route and
// the REAL createWalkinTicket against a small stateful fake of barber_walkin_queue (Stripe, rate
// limiter and the admin client are stubbed; no DB, no network). The fake enforces the
// payment_intent_id unique index the way Postgres does (23505), so "same ticket, no new insert, no
// counter advance" is observed rather than assumed.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/ratelimit", () => ({
  applyRateLimit: vi.fn(() => Promise.resolve(null)),
  paymentLimiter: {},
  getClientIp: () => "1.2.3.4",
}));
vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ BOOKING_HMAC_SECRET: "s" }) }));

const PI_ID = "pi_walkin_1";
const SALON = "salon-1";
const retrieve = vi.fn();
vi.mock("@/lib/stripe", () => ({ getStripe: () => ({ paymentIntents: { retrieve } }) }));

type Row = { id: string; salon_id: string; ticket_code: string; position: number; payment_intent_id: string | null; status: string; tracking_token_hash: string | null };
type Err = { code?: string; message: string } | null;

// Test controls + counters (reset in beforeEach).
let rows: Row[];
let seq: number; // salons.walkin_ticket_seq
let rpcCalls: number;
let insertCalls: number;
let tokenWrites: number; // update(tracking_token_hash) calls
let piLookupError: boolean; // every payment_intent_id lookup errors
let piLookupErrorOnce: boolean; // only the first one errors
let beforeInsert: (() => void) | null; // lets a test make a concurrent process win first

function queueBuilder() {
  const f: { pi?: string; head?: boolean; update?: Record<string, unknown>; id?: string } = {};
  let op: "select" | "insert" | "update" = "select";
  let insertVals: Record<string, unknown> = {};
  const b: any = {};
  b.select = (_c?: string, o?: { head?: boolean }) => { if (o?.head) f.head = true; return b; };
  b.eq = (col: string, v: string) => { if (col === "payment_intent_id") f.pi = v; if (col === "id") f.id = v; return b; };
  for (const m of ["in", "lt", "not", "order", "limit"]) b[m] = () => b;
  b.insert = (v: Record<string, unknown>) => { op = "insert"; insertVals = v; return b; };
  b.update = (v: Record<string, unknown>) => { op = "update"; f.update = v; return b; };
  const runInsert = (): { data: unknown; error: Err } => {
    insertCalls++;
    beforeInsert?.();
    const dupPi = insertVals.payment_intent_id && rows.some((r) => r.payment_intent_id === insertVals.payment_intent_id);
    const dupPos = rows.some((r) => r.salon_id === insertVals.salon_id && r.position === insertVals.position && ["waiting", "in_chair"].includes(r.status));
    if (dupPi || dupPos) return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
    const row: Row = { id: `q-${rows.length + 1}`, salon_id: insertVals.salon_id as string, ticket_code: insertVals.ticket_code as string, position: insertVals.position as number, payment_intent_id: (insertVals.payment_intent_id as string) ?? null, status: "waiting", tracking_token_hash: insertVals.tracking_token_hash as string };
    rows.push(row);
    return { data: { id: row.id, ticket_code: row.ticket_code, position: row.position }, error: null };
  };
  const read = (): { data: unknown; error: Err } => {
    if (f.pi) {
      if (piLookupError || piLookupErrorOnce) { piLookupErrorOnce = false; return { data: null, error: { message: "db down" } }; }
      const r = rows.find((x) => x.payment_intent_id === f.pi);
      return { data: r ? { id: r.id, ticket_code: r.ticket_code, position: r.position } : null, error: null };
    }
    const active = rows.filter((r) => ["waiting", "in_chair"].includes(r.status));
    const last = active.sort((a, z) => z.position - a.position)[0];
    return { data: last ? { position: last.position } : null, error: null };
  };
  b.single = () => Promise.resolve(op === "insert" ? runInsert() : read());
  b.maybeSingle = () => Promise.resolve(read());
  b.then = (ok: any, bad: any) => {
    let res: any;
    if (op === "update") {
      tokenWrites++;
      const r = rows.find((x) => x.id === f.id);
      if (r) r.tracking_token_hash = f.update!.tracking_token_hash as string;
      res = { data: null, error: null };
    } else if (f.head) res = { count: rows.length, error: null };
    else res = { data: [], error: null };
    return Promise.resolve(res).then(ok, bad);
  };
  return b;
}

vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      if (table === "barber_walkin_queue") return queueBuilder();
      if (table === "staff_members") { const b: any = {}; b.select = b.eq = () => b; b.then = (ok: any) => Promise.resolve({ data: [{ id: "st-1" }], error: null }).then(ok); return b; }
      throw new Error(`unexpected table ${table}`);
    },
    rpc: (fn: string) => {
      if (fn !== "next_walkin_ticket_seq") throw new Error(`unexpected rpc ${fn}`);
      rpcCalls++;
      return Promise.resolve({ data: ++seq, error: null });
    },
  }),
}));

function pi(over: Record<string, unknown> = {}) {
  return { id: PI_ID, status: "requires_capture", metadata: { type: "walk_in", salon_id: SALON, service_id: "svc-1" }, latest_charge: null, ...over };
}

async function confirm() {
  const { POST } = await import("@/app/api/walkin/confirm/route");
  const res = await POST(new NextRequest("http://localhost/api/walkin/confirm", { method: "POST", body: JSON.stringify({ payment_intent_id: PI_ID }) }));
  return { status: res.status, body: await res.json() };
}

let errSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  rows = []; seq = 0; rpcCalls = 0; insertCalls = 0; tokenWrites = 0;
  piLookupError = false; piLookupErrorOnce = false; beforeInsert = null;
  retrieve.mockReset();
  retrieve.mockResolvedValue(pi());
  errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => errSpy.mockRestore());

describe("POST /api/walkin/confirm idempotency", () => {
  it("first call issues a ticket", async () => {
    const r = await confirm();
    expect(r.status).toBe(200);
    expect(r.body.ticket_number).toBe("A01");
    expect(r.body.tracking_token).toBeTruthy();
    expect(insertCalls).toBe(1);
    expect(rows).toHaveLength(1);
    expect(rows[0].payment_intent_id).toBe(PI_ID);
  });

  it("retry with the same PI returns the same ticket: no new insert, counter not advanced", async () => {
    const first = await confirm();
    const second = await confirm();
    expect(second.status).toBe(200);
    expect(second.body.ticket_number).toBe(first.body.ticket_number);
    expect(second.body.queue_id).toBe(first.body.queue_id);
    expect(insertCalls).toBe(1);
    expect(rpcCalls).toBe(1); // the counter RPC only ran for the first call
    expect(seq).toBe(1);
    expect(rows).toHaveLength(1);
    expect(second.body.tracking_token).toBeTruthy(); // a retry still gets a usable token (rotated)
  });

  it("23505 race on payment_intent_id returns the winner's ticket", async () => {
    // Our lookup finds nothing, then a concurrent process inserts this PI's row just before our insert.
    beforeInsert = () => {
      beforeInsert = null;
      rows.push({ id: "q-winner", salon_id: SALON, ticket_code: "A07", position: 1, payment_intent_id: PI_ID, status: "waiting", tracking_token_hash: "h" });
    };
    const r = await confirm();
    expect(r.status).toBe(200);
    expect(r.body.ticket_number).toBe("A07");
    expect(r.body.queue_id).toBe("q-winner");
    expect(rows).toHaveLength(1); // the loser inserted nothing
    expect(insertCalls).toBe(1); // one attempt, rejected by the unique index
    expect(r.body.tracking_token).toBeTruthy(); // loser mints its own token for the winner's row
  });

  it("existing-ticket lookup error falls through to insert; the unique index still returns the one ticket", async () => {
    await confirm(); // ticket A01 exists
    piLookupErrorOnce = true; // the retry's first lookup fails transiently
    const retry = await confirm();
    expect(retry.status).toBe(200);
    expect(retry.body.ticket_number).toBe("A01");
    expect(rows).toHaveLength(1);
    expect(rpcCalls).toBe(2); // safe but not free: the counter advanced, so number A02 is burnt (gap)
  });

  it("existing-ticket lookup error that persists surfaces as 500, never a second ticket", async () => {
    await confirm();
    piLookupError = true; // the winner re-read also fails, so the loop exhausts
    const retry = await confirm();
    expect(retry.status).toBe(500);
    expect(rows).toHaveLength(1);
  });

  // Stripe's amount_capturable_updated webhook runs the same createWalkinTicket as a backstop and
  // throws its result away. If it lands AFTER the customer's confirm it must not rotate the
  // tracking token, or the token the customer already holds stops working.
  it("webhook backstop after the client confirm leaves the customer's token valid", async () => {
    const first = await confirm();
    const hashAfterClient = rows[0].tracking_token_hash;
    const writesAfterClient = tokenWrites;

    const { createWalkinTicket } = await import("@/lib/barber/walkin-ticket");
    const { createAdminSupabaseClient } = await import("@/lib/supabase");
    const res = await createWalkinTicket(createAdminSupabaseClient() as any, {
      pi: pi() as any, salonId: SALON, serviceId: "svc-1", issueToken: false,
    });

    const { verifyTrackingToken } = await import("@/lib/walkin/authz");
    expect(verifyTrackingToken(first.body.tracking_token, rows[0].tracking_token_hash)).toBe(true);
    expect(rows[0].tracking_token_hash).toBe(hashAfterClient);
    expect(tokenWrites).toBe(writesAfterClient);
    expect(res.ticket_number).toBe(first.body.ticket_number);
    expect(res.tracking_token).toBeNull();
  });

  it("webhook that loses a 23505 race also leaves the winner's token alone", async () => {
    beforeInsert = () => {
      beforeInsert = null;
      rows.push({ id: "q-winner", salon_id: SALON, ticket_code: "A07", position: 1, payment_intent_id: PI_ID, status: "waiting", tracking_token_hash: "winner-hash" });
    };
    const { createWalkinTicket } = await import("@/lib/barber/walkin-ticket");
    const { createAdminSupabaseClient } = await import("@/lib/supabase");
    const res = await createWalkinTicket(createAdminSupabaseClient() as any, {
      pi: pi() as any, salonId: SALON, serviceId: "svc-1", issueToken: false,
    });
    expect(rows[0].tracking_token_hash).toBe("winner-hash");
    expect(res.ticket_number).toBe("A07");
    expect(res.tracking_token).toBeNull();
  });
});
