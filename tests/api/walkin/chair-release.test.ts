// Ending a walk-in (completed / no_show / cancelled) reopens the online slots the chair blocked
// with block_reason 'system'. The staff route closes a DEACTIVATED stylist's future slots with the
// same reason, so the release must stay inside this chair's window and skip inactive stylists.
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
let chairStaffActive = true;
let callerIsAdmin = false;
let ENTRY: Record<string, unknown> = {};

function resolve(call: Call) {
  const has = (op: string, col: string, val?: unknown) =>
    call.ops.some((o) => o[0] === op && o[1] === col && (val === undefined || o[2] === val));
  switch (call.table) {
    case "barber_walkin_queue":
      if (has("neq", "id")) return { data: [], error: null }; // other in_chair entries of the stylist: none
      return { data: call.ops.some((o) => o[0] === "update") ? { ...ENTRY, status: "completed" } : ENTRY, error: null };
    case "salons":
      return { data: { id: "salon-1", owner_id: "owner-1", name: "Salon" }, error: null };
    case "staff_members":
      if (has("eq", "id", "barber-1")) return { data: { is_active: chairStaffActive }, error: null };
      // Real filter semantics: a row is returned only if it matches every eq the caller applied.
      if (!staffRow) return { data: null, error: null };
      if (has("eq", "is_active", true) && !staffRow.is_active) return { data: null, error: null };
      return { data: staffRow, error: null };
    case "availability_slots":
      return { data: [{ id: "s1", starts_at: "2026-11-20T10:00:00.000Z", ends_at: "2026-11-20T10:10:00.000Z" }], error: null };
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

let callerId = "owner-1";
vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: () => Promise.resolve({ auth: { getUser: () => Promise.resolve({ data: { user: { id: callerId } } }) } }),
  createAdminSupabaseClient: () => db(),
}));

import { PATCH } from "@/app/api/walkin/queue/[id]/route";

function finish(status: string) {
  return PATCH(
    new NextRequest("http://localhost/api/walkin/queue/q1", { method: "PATCH", body: JSON.stringify({ status }) }),
    { params: Promise.resolve({ id: "q1" }) },
  );
}
const releases = () => calls.filter((c) => c.table === "availability_slots" && c.ops.some((o) => o[0] === "update"));
const selects = () => calls.filter((c) => c.table === "availability_slots" && c.ops.some((o) => o[0] === "select"));
const op = (c: Call, name: string, col: string) => c.ops.find((o) => o[0] === name && o[1] === col)?.[2];

const NOW = new Date("2026-11-20T10:00:00Z");
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  calls = [];
  chairStaffActive = true;
  ENTRY = { id: "q1", salon_id: "salon-1", status: "in_chair", payment_intent_id: null, assigned_barber_id: "barber-1",
    service_id: null, started_at: "2026-11-20T09:50:00Z" };
});

describe("walk-in end releases only this chair's own blocks", () => {
  it("active stylist: reopens slots inside the chair window only", async () => {
    expect((await finish("completed")).status).toBe(200);
    const [find] = selects();
    expect(op(find, "eq", "block_reason")).toBe("system");
    expect(op(find, "lt", "starts_at")).toBe("2026-11-20T10:20:00.000Z"); // 09:50 + 30 min default
    expect(op(find, "gt", "ends_at")).toBe(NOW.toISOString());
    expect(releases()).toHaveLength(1);
  });

  it("overran the service length: the window still ends at start + service length, not now", async () => {
    ENTRY.started_at = "2026-11-20T09:00:00Z";
    expect((await finish("no_show")).status).toBe(200);
    expect(op(selects()[0], "lt", "starts_at")).toBe("2026-11-20T09:30:00.000Z");
  });

  it("deactivated stylist: nothing reopened (their slots stay closed)", async () => {
    chairStaffActive = false;
    expect((await finish("completed")).status).toBe(200);
    expect(releases()).toHaveLength(0);
  });

  it("cancelled before reaching the chair: nothing to reopen", async () => {
    ENTRY = { ...ENTRY, status: "waiting", started_at: null };
    expect((await finish("cancelled")).status).toBe(200);
    expect(releases()).toHaveLength(0);
  });
});
