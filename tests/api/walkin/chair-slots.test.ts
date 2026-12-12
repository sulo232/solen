// A walk-in ending reopens only the slots THIS entry blocked, against an in-memory copy of the
// tables so the assertions are about resulting slot state, not about which filters were sent.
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
vi.mock("@/lib/stripe", () => ({ getStripe: () => ({}) }));
vi.mock("@/lib/sms", () => ({ sendSMS: vi.fn(() => Promise.resolve(true)) }));

type Row = Record<string, any>;
let T: Record<string, Row[]> = {};

function run(table: string, ops: [string, ...any[]][]) {
  const rows = T[table] ?? [];
  const val = (r: Row, c: string) => (c === "starts_at" || c === "ends_at" ? Date.parse(r[c]) : r[c]);
  const arg = (c: string, v: any) => (c === "starts_at" || c === "ends_at" ? Date.parse(v) : v);
  const hit = rows.filter((r) => ops.every(([op, c, v]) => {
    if (op === "eq") return r[c] === v;
    if (op === "neq") return r[c] !== v;
    if (op === "in") return (v as any[]).includes(r[c]);
    if (op === "is") return (r[c] ?? null) === v;
    if (op === "lt") return val(r, c) < arg(c, v);
    if (op === "gt") return val(r, c) > arg(c, v);
    return true;
  }));
  const copies = hit.map((r) => ({ ...r })); // a read must not see a later write to the same row
  const upd = ops.find((o) => o[0] === "update");
  if (upd) hit.forEach((r) => Object.assign(r, upd[1]));
  return upd ? hit.map((r) => ({ ...r })) : copies;
}

function db() {
  return {
    from(table: string) {
      const ops: [string, ...any[]][] = [];
      const q: any = {};
      for (const op of ["select", "eq", "neq", "in", "is", "gt", "lt", "order", "limit", "update"]) {
        q[op] = (...a: any[]) => { ops.push([op, ...a] as any); return q; };
      }
      q.maybeSingle = q.single = () => Promise.resolve({ data: run(table, ops)[0] ?? null, error: null });
      q.then = (ok: any, bad: any) => Promise.resolve({ data: run(table, ops), error: null }).then(ok, bad);
      return q;
    },
    rpc: vi.fn(() => Promise.resolve({ data: null, error: null })),
  };
}
vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: () => Promise.resolve({ auth: { getUser: () => Promise.resolve({ data: { user: { id: "owner-1" } } }) } }),
  createAdminSupabaseClient: () => db(),
}));

import { PATCH } from "@/app/api/walkin/queue/[id]/route";

const patch = (body: Record<string, unknown>) =>
  PATCH(new NextRequest("http://localhost/api/walkin/queue/q1", { method: "PATCH", body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: "q1" }) });
const at = (hhmm: string) => `2026-11-20T${hhmm}:00.000Z`;
const slot = (id: string, staff: string, from: string, to: string, status: string, extra: Row = {}): Row => ({
  id, salon_id: "salon-1", staff_member_id: staff, starts_at: at(from), ends_at: at(to), status,
  block_reason: status === "blocked" ? "system" : null, booking_id: null, ...extra,
});
const state = (id: string) => {
  const s = T.availability_slots.find((r) => r.id === id)!;
  return `${s.status}/${s.block_reason}`;
};

// "Now" is 10:00. q1 is in barber-1's chair since 09:50 (no service: 30 min window, 09:50-10:20).
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(at("10:00")));
  T = {
    salons: [{ id: "salon-1", owner_id: "owner-1", name: "Salon" }],
    profiles: [{ id: "owner-1", role: "customer" }],
    staff_members: [
      { id: "barber-1", salon_id: "salon-1", is_active: true },
      { id: "barber-2", salon_id: "salon-1", is_active: true },
    ],
    services: [],
    barber_walkin_queue: [
      { id: "q1", salon_id: "salon-1", status: "in_chair", assigned_barber_id: "barber-1", service_id: null,
        payment_intent_id: null, started_at: at("09:50") },
    ],
    availability_slots: [
      slot("inA", "barber-1", "10:00", "10:10", "blocked"),
      slot("inB", "barber-1", "10:10", "10:20", "blocked"),
      slot("after", "barber-1", "10:20", "10:30", "blocked"), // 'system' block outside q1's window
      slot("booked", "barber-1", "10:00", "10:10", "booked", { booking_id: "b1" }),
      slot("other", "barber-2", "10:00", "10:10", "blocked"),
    ],
  };
});

describe("walk-in release reopens only this entry's own blocks", () => {
  it("reopens the window's slots; leaves a block outside it, a booked slot and other stylists alone", async () => {
    expect((await patch({ status: "completed" })).status).toBe(200);
    expect([state("inA"), state("inB")]).toEqual(["available/null", "available/null"]);
    expect(state("after")).toBe("blocked/system");
    expect(state("booked")).toBe("booked/null");
    expect(state("other")).toBe("blocked/system");
  });

  it("keeps blocked the slots a second in_chair walk-in of the same stylist still occupies", async () => {
    // q2 sat down at 10:10 (window 10:10-10:40): inB is its chair, inA is only q1's.
    T.barber_walkin_queue.push({ id: "q2", salon_id: "salon-1", status: "in_chair", assigned_barber_id: "barber-1",
      service_id: null, started_at: at("10:10") });
    expect((await patch({ status: "completed" })).status).toBe(200);
    expect(state("inA")).toBe("available/null");
    expect(state("inB")).toBe("blocked/system");
    expect(state("after")).toBe("blocked/system");
  });

  it("ran over its service length: a block that began after the window is not this entry's", async () => {
    T.barber_walkin_queue[0].started_at = at("09:00"); // window 09:00-09:30, it is now 10:00
    T.availability_slots.push(slot("straddle", "barber-1", "09:55", "10:05", "blocked"));
    expect((await patch({ status: "no_show" })).status).toBe(200);
    expect(state("straddle")).toBe("blocked/system");
  });

  it("reassigned A -> B while in the chair: A's blocks for this entry reopen, B's window closes", async () => {
    T.availability_slots.push(
      slot("b-in1", "barber-2", "10:00", "10:10", "available"),
      slot("b-in2", "barber-2", "10:10", "10:20", "available"),
      slot("b-out", "barber-2", "10:30", "10:40", "available"), // past the new 30 min window
    );
    expect((await patch({ status: "in_chair", assigned_barber_id: "barber-2" })).status).toBe(200);
    expect([state("inA"), state("inB")]).toEqual(["available/null", "available/null"]); // barber-1 freed
    expect(state("after")).toBe("blocked/system"); // not this entry's
    expect(state("booked")).toBe("booked/null");
    expect([state("b-in1"), state("b-in2")]).toEqual(["blocked/system", "blocked/system"]);
    expect(state("b-out")).toBe("available/null");
    expect(T.barber_walkin_queue[0].assigned_barber_id).toBe("barber-2");
  });

  it("ended while naming another stylist: the blocks on the stylist it sat with are the ones reopened", async () => {
    expect((await patch({ status: "completed", assigned_barber_id: "barber-2" })).status).toBe(200);
    expect([state("inA"), state("inB")]).toEqual(["available/null", "available/null"]);
    expect(state("other")).toBe("blocked/system"); // barber-2's own block is untouched
  });

  it("sent back from the chair to waiting: its blocks reopen", async () => {
    expect((await patch({ status: "waiting" })).status).toBe(200);
    expect([state("inA"), state("inB")]).toEqual(["available/null", "available/null"]);
    expect(state("after")).toBe("blocked/system");
    expect(state("other")).toBe("blocked/system");
  });
});
