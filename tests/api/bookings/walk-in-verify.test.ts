// tests/api/bookings/walk-in-verify.test.ts
//
// GET /api/bookings/walk-in-verify: drives the REAL route. Admin client, env and rate limiter are
// stubbed (no DB, no network). The point: a DB read error must surface as 500 LOOKUP_FAILED, never
// as "not found" (invalid link) and never as "unpaid" (a customer who already paid is asked to pay
// again).

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "crypto";
import { NextRequest } from "next/server";

const SECRET = "test-hmac-secret";
vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ BOOKING_HMAC_SECRET: SECRET }) }));
vi.mock("@/lib/ratelimit", () => ({
  applyRateLimit: vi.fn(() => Promise.resolve(null)),
  generalLimiter: {},
  getClientIp: () => "1.2.3.4",
}));
vi.mock("@/lib/walkin/authz", () => ({ mintTrackingToken: vi.fn(() => Promise.resolve("fresh-token")) }));

type Res = { data: unknown; error: { message: string; code?: string } | null };
let bookingRes: Res;
let queueRes: Res;
let countRes: { count: number | null; error: { message: string } | null };

vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      const b: any = {};
      for (const m of ["select", "eq", "in", "lt"]) b[m] = () => b;
      if (table === "bookings") {
        b.single = () => Promise.resolve(bookingRes);
      } else if (table === "barber_walkin_queue") {
        b.single = () => Promise.resolve(queueRes); // ticket row read
        b.then = (f: any, r: any) => Promise.resolve(countRes).then(f, r); // head count (awaited)
      } else {
        throw new Error(`unexpected table ${table}`);
      }
      return b;
    },
  }),
}));

function token(bookingId = "bk-1", expiry = Math.floor(Date.now() / 1000) + 3600, secret = SECRET) {
  const hmac = crypto.createHmac("sha256", secret).update(`${bookingId}:${expiry}`).digest("hex");
  return Buffer.from(`${bookingId}:${expiry}:${hmac}`).toString("base64url");
}

async function get(tok: string | null = token()) {
  const { GET } = await import("@/app/api/bookings/walk-in-verify/route");
  const url = `http://localhost/api/bookings/walk-in-verify${tok ? `?token=${tok}` : ""}`;
  const res = await GET(new NextRequest(url));
  return { status: res.status, body: await res.json() };
}

const baseBooking = {
  id: "bk-1", salon_id: "salon-1", service_id: "svc-1", staff_member_id: null, walkin_queue_id: null,
  starts_at: "2026-11-22T10:00:00Z", price_paid: 30, payment_status: "pending", paid_via: "walk_in",
  salons: { name: "S", slug: "s" }, services: { name_de: "Schnitt", duration_minutes: 30 }, staff_members: null,
};

let errSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  bookingRes = { data: { ...baseBooking }, error: null };
  queueRes = { data: null, error: null };
  countRes = { count: 0, error: null };
  errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => errSpy.mockRestore());

describe("GET /api/bookings/walk-in-verify", () => {
  it("booking read error -> 500 LOOKUP_FAILED (not 404)", async () => {
    bookingRes = { data: null, error: { message: "connection reset", code: "08006" } };
    const r = await get();
    expect(r.status).toBe(500);
    expect(r.body).toEqual({ error: "Could not load booking", code: "LOOKUP_FAILED" });
    expect(errSpy).toHaveBeenCalled();
  });

  it("no row (PGRST116) -> 404", async () => {
    bookingRes = { data: null, error: { message: "0 rows", code: "PGRST116" } };
    expect((await get()).status).toBe(404);
  });

  it("null data with no error -> 404", async () => {
    bookingRes = { data: null, error: null };
    expect((await get()).status).toBe(404);
  });

  it("queue read error with walkin_queue_id set -> 500, not a 200 with ticket_number null", async () => {
    bookingRes = { data: { ...baseBooking, walkin_queue_id: "q-err" }, error: null };
    queueRes = { data: null, error: { message: "timeout", code: "57014" } };
    const r = await get();
    expect(r.status).toBe(500);
    expect(r.body).toEqual({ error: "Could not load booking", code: "LOOKUP_FAILED" });
    expect(r.body.booking).toBeUndefined();
  });

  it("queue row already issued -> 200 with the ticket (contrast)", async () => {
    bookingRes = { data: { ...baseBooking, walkin_queue_id: "q-ok" }, error: null };
    queueRes = { data: { ticket_code: "A07", position: 3, estimated_wait_minutes: 20 }, error: null };
    countRes = { count: null, error: { message: "count failed" } }; // display-only: must not fail the request
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.body.booking.ticket_number).toBe("A07");
    expect(r.body.booking.queue_ahead).toBe(0);
  });

  it("happy unpaid -> 200 with ticket_number null", async () => {
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.body.booking.ticket_number).toBeNull();
    expect(r.body.booking.id).toBe("bk-1");
  });

  it("paid -> 409", async () => {
    bookingRes = { data: { ...baseBooking, payment_status: "paid" }, error: null };
    expect((await get()).status).toBe(409);
  });

  it("bad token -> 403; missing token -> 400", async () => {
    expect((await get(token("bk-1", undefined, "wrong-secret"))).status).toBe(403);
    expect((await get(null)).status).toBe(400);
  });
});
