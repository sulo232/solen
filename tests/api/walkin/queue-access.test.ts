// PATCH /api/walkin/queue/[id] moves money (captures the card hold on "completed", the no-show fee
// on "no_show"), so only the owner, a platform admin, or an ACTIVE staff member with the calendar
// area may call it. Before: any staff_members row for the salon passed, deactivated or not.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/feature-flags", () => ({
  checkFeatureEnabled: vi.fn(() => Promise.resolve(null)),
  checkUserBanned: vi.fn(() => Promise.resolve(null)),
}));
vi.mock("@/lib/ratelimit", () => ({
  applyRateLimit: vi.fn(() => Promise.resolve(null)),
  generalLimiter: {},
  getClientIp: vi.fn(() => "127.0.0.1"),
}));
vi.mock("@/lib/validations", () => ({
  validateBody: vi.fn((_s: unknown, body: unknown) => ({ data: body, error: null })),
  walkinUpdateSchema: {},
}));
const stripeRetrieve = vi.fn(() => Promise.resolve({ status: "requires_capture" }));
const stripeCapture = vi.fn(() => Promise.resolve({ status: "succeeded" }));
vi.mock("@/lib/stripe", () => ({
  getStripe: () => ({ paymentIntents: { retrieve: stripeRetrieve, capture: stripeCapture } }),
}));
vi.mock("@/lib/sms", () => ({ sendSMS: vi.fn(() => Promise.resolve(true)) }));

type Op = [string, ...unknown[]];
type Call = { table: string; ops: Op[] };
let calls: Call[] = [];
let staffRow: { id: string; permissions: Record<string, boolean>; is_active: boolean } | null = null;
let callerIsAdmin = false;
const ENTRY = { id: "q1", salon_id: "salon-1", status: "in_chair", payment_intent_id: "pi_1", assigned_barber_id: null, service_id: null };

function resolve(call: Call) {
  const has = (op: string, col: string, val?: unknown) =>
    call.ops.some((o) => o[0] === op && o[1] === col && (val === undefined || o[2] === val));
  switch (call.table) {
    case "barber_walkin_queue":
      return { data: call.ops.some((o) => o[0] === "update") ? { ...ENTRY, status: "completed" } : ENTRY, error: null };
    case "salons":
      return { data: { id: "salon-1", owner_id: "owner-1", name: "Salon" }, error: null };
    case "staff_members":
      // Real filter semantics: a row is returned only if it matches every eq the caller applied.
      if (!staffRow) return { data: null, error: null };
      if (has("eq", "is_active", true) && !staffRow.is_active) return { data: null, error: null };
      return { data: staffRow, error: null };
    case "profiles":
      return { data: { role: callerIsAdmin ? "admin" : "customer" }, error: null };
    default:
      return { data: null, error: null };
  }
}

function db() {
  return {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const q: any = {};
      for (const op of ["select", "eq", "neq", "in", "is", "gt", "gte", "lt", "lte", "order", "limit", "insert", "update", "delete"]) {
        q[op] = (...args: unknown[]) => { call.ops.push([op, ...args]); return q; };
      }
      q.single = q.maybeSingle = () => Promise.resolve(resolve(call));
      q.then = (ok: any, bad: any) => Promise.resolve(resolve(call)).then(ok, bad);
      return q;
    },
    rpc: vi.fn(() => Promise.resolve({ data: null, error: null })),
  };
}

let callerId: string | null = "staff-user";
vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: () => Promise.resolve({ auth: { getUser: () => Promise.resolve({ data: { user: callerId ? { id: callerId } : null } }) } }),
  createAdminSupabaseClient: () => db(),
}));

import { PATCH } from "@/app/api/walkin/queue/[id]/route";

function complete() {
  return PATCH(
    new NextRequest("http://localhost/api/walkin/queue/q1", { method: "PATCH", body: JSON.stringify({ status: "completed" }) }),
    { params: Promise.resolve({ id: "q1" }) },
  );
}
const queueWrites = () => calls.filter((c) => c.table === "barber_walkin_queue" && c.ops.some((o) => o[0] === "update"));

beforeEach(() => {
  calls = [];
  staffRow = null;
  callerIsAdmin = false;
  callerId = "staff-user";
  stripeRetrieve.mockClear();
  stripeCapture.mockClear();
});

describe("walk-in queue PATCH access", () => {
  it("deactivated staff member: 403, no status change, no capture", async () => {
    staffRow = { id: "st1", permissions: { calendar: true }, is_active: false };
    const res = await complete();
    expect(res.status).toBe(403);
    expect(queueWrites()).toHaveLength(0);
    expect(stripeCapture).not.toHaveBeenCalled();
  });

  it("active staff member without the calendar area: 403, no capture", async () => {
    staffRow = { id: "st1", permissions: { clients: true }, is_active: true };
    const res = await complete();
    expect(res.status).toBe(403);
    expect(queueWrites()).toHaveLength(0);
    expect(stripeCapture).not.toHaveBeenCalled();
  });

  it("stranger with no staff row: 403", async () => {
    const res = await complete();
    expect(res.status).toBe(403);
    expect(stripeCapture).not.toHaveBeenCalled();
  });

  it("active staff member with calendar: completes and captures the hold", async () => {
    staffRow = { id: "st1", permissions: { calendar: true }, is_active: true };
    const res = await complete();
    expect(res.status).toBe(200);
    expect(queueWrites()).toHaveLength(1);
    expect(stripeCapture).toHaveBeenCalledWith("pi_1");
  });

  it("not signed in: 401, no capture", async () => {
    callerId = null;
    const res = await complete();
    expect(res.status).toBe(401);
    expect(stripeCapture).not.toHaveBeenCalled();
  });

  it("platform admin with no staff row: completes", async () => {
    callerId = "admin-user";
    callerIsAdmin = true;
    const res = await complete();
    expect(res.status).toBe(200);
    expect(stripeCapture).toHaveBeenCalledTimes(1);
  });

  it("salon owner: completes", async () => {
    callerId = "owner-1";
    const res = await complete();
    expect(res.status).toBe(200);
    expect(stripeCapture).toHaveBeenCalledTimes(1);
  });
});
