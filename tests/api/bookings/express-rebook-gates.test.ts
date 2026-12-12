// POST /api/bookings/express-rebook/confirm must pass the same salon gates as every other
// booking creator (lib/bookings/salon-booking-gate.ts) and only accept the caller's own
// source booking, all before any write.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/feature-flags", () => ({
  checkFeatureEnabled: vi.fn(() => Promise.resolve(null)),
  checkUserBanned: vi.fn(() => Promise.resolve(null)),
}));
vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: vi.fn(() => Promise.resolve(null)), generalLimiter: {} }));

const SLOT_ID = "11111111-1111-4111-8111-111111111111";
const SERVICE_ID = "22222222-2222-4222-8222-222222222222";
const STAFF_ID = "44444444-4444-4444-8444-444444444444";
const OTHER_STAFF_ID = "55555555-5555-4555-8555-555555555555";
const SOURCE_ID = "33333333-3333-4333-8333-333333333333";

const slot = {
  id: SLOT_ID, salon_id: "salon1", service_id: SERVICE_ID, price_override: null,
  starts_at: "2026-11-20T09:00:00Z", ends_at: "2026-11-20T10:00:00Z", status: "available", capacity: 1,
};
const openSalon = {
  owner_id: "owner", is_active: true, listed_on_marketplace: true, is_test: false,
  online_booking_enabled: true, vacation_start: null, vacation_end: null,
  payment_mode: "at_salon", payment_mode_admin: null, payment_mode_enforced: false,
  booking_confirmation_mode: "instant",
};

let salonRow: Record<string, unknown> = openSalon;
let sourceRow: Record<string, unknown> | null = null;
let bookingInserts: Record<string, unknown>[] = [];
let bookingDeletes: number;
let slotUpdates: Record<string, unknown>[] = [];
let slotRow: Record<string, unknown> = slot;
let deleteError: { message: string } | null = null;
let slotUpdateRows: { id: string }[];
let sourceEqs: [string, unknown][] = [];

vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: () => Promise.resolve({
    auth: { getUser: () => Promise.resolve({ data: { user: { id: "u1" } } }) },
  }),
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      if (table === "availability_slots") {
        const b = makeQueryBuilder({ data: slotRow, error: null });
        b.update = vi.fn((row: Record<string, unknown>) => {
          slotUpdates.push(row);
          return makeQueryBuilder({ data: slotUpdateRows, error: null });
        });
        return b;
      }
      if (table === "staff_members") return makeQueryBuilder({ data: { id: STAFF_ID, is_active: true }, error: null });
      if (table === "services") return makeQueryBuilder({ data: { price: 80, is_active: true }, error: null });
      if (table === "salons") return makeQueryBuilder({ data: salonRow, error: null });
      if (table === "profiles") return makeQueryBuilder({ data: { role: "customer" }, error: null }); // isViewerAdmin
      if (table === "bookings") {
        const b = makeQueryBuilder({ data: sourceRow, error: null }); // source-booking lookup
        b.eq = vi.fn((col: string, val: unknown) => { sourceEqs.push([col, val]); return b; });
        b.insert = vi.fn((row: Record<string, unknown>) => {
          bookingInserts.push(row);
          return makeQueryBuilder({ data: { id: "b1", ...row }, error: null });
        });
        b.delete = vi.fn(() => { bookingDeletes++; return makeQueryBuilder({ data: null, error: deleteError }); });
        return b;
      }
      throw new Error(`unexpected admin table ${table}`);
    },
  }),
}));

import { POST } from "@/app/api/bookings/express-rebook/confirm/route";

const post = (body: Record<string, unknown> = {}) => POST(new NextRequest("http://localhost/api/bookings/express-rebook/confirm", {
  method: "POST",
  body: JSON.stringify({ slot_id: SLOT_ID, ...body }),
}));

async function expectRefused(res: Response, status: number, code?: string) {
  expect(res.status).toBe(status);
  if (code) expect((await res.json()).code).toBe(code);
  expect(bookingInserts).toHaveLength(0);
  expect(slotUpdates).toHaveLength(0);
}

beforeEach(() => {
  salonRow = openSalon; sourceRow = null; bookingInserts = []; bookingDeletes = 0;
  slotUpdates = []; slotUpdateRows = [{ id: SLOT_ID }]; sourceEqs = [];
  slotRow = slot; deleteError = null;
});

describe("express-rebook confirm applies the salon booking gates", () => {
  it("plain at_salon instant salon: confirmed (contrast case)", async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(bookingInserts).toHaveLength(1);
    expect(bookingInserts[0].status).toBe("confirmed");
  });

  it("manual_approval salon: pending_approval, from the gate result", async () => {
    salonRow = { ...openSalon, booking_confirmation_mode: "manual_approval" };
    await post();
    expect(bookingInserts[0].status).toBe("pending_approval");
  });

  it("admin-enforced prepay over an at_salon salon: pending, payment_status none", async () => {
    salonRow = { ...openSalon, payment_mode: "at_salon", payment_mode_admin: "prepay", payment_mode_enforced: true };
    const res = await post();
    expect(res.status).toBe(200);
    expect(bookingInserts[0].status).toBe("pending");
    expect(bookingInserts[0].payment_status).toBe("none");
  });

  it("deactivated salon: 404, nothing written", async () => {
    salonRow = { ...openSalon, is_active: false };
    await expectRefused(await post(), 404, "SALON_NOT_FOUND");
  });

  it("online booking off: 403, nothing written", async () => {
    salonRow = { ...openSalon, online_booking_enabled: false };
    await expectRefused(await post(), 403, "ONLINE_BOOKING_DISABLED");
  });

  it("slot date inside the vacation window: 403, nothing written", async () => {
    salonRow = { ...openSalon, vacation_start: "2026-11-18", vacation_end: "2026-11-22" };
    await expectRefused(await post(), 403, "SALON_ON_VACATION");
  });

  it("source_booking_id that is not the caller's booking at this salon: refused, nothing written", async () => {
    sourceRow = null; // the lookup is scoped to user_id + salon_id, so a foreign booking matches no row
    await expectRefused(await post({ source_booking_id: SOURCE_ID }), 403, "SOURCE_BOOKING_INVALID");
    expect(sourceEqs).toEqual(expect.arrayContaining([["user_id", "u1"], ["salon_id", "salon1"]]));
  });

  it("own source_booking_id: accepted and written as rebooked_from_id", async () => {
    sourceRow = { id: SOURCE_ID };
    const res = await post({ source_booking_id: SOURCE_ID });
    expect(res.status).toBe(200);
    expect(bookingInserts[0].rebooked_from_id).toBe(SOURCE_ID);
  });
});

describe("express-rebook confirm claims the slot through claimSlot", () => {
  it("the slot update carries status, booking_id and booked_by", async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(slotUpdates).toEqual([{ status: "booked", booking_id: "b1", booked_by: "u1" }]);
  });

  it("a lost claim deletes the inserted booking and returns 409 SLOT_TAKEN", async () => {
    slotUpdateRows = [];
    const res = await post();
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("SLOT_TAKEN");
    expect(bookingInserts).toHaveLength(1);
    expect(bookingDeletes).toBe(1);
  });
});

describe("express-rebook confirm: staff_id must match the slot's own stylist", () => {
  it("mismatch: 400 STAFF_SLOT_MISMATCH before any insert", async () => {
    slotRow = { ...slot, staff_member_id: OTHER_STAFF_ID };
    await expectRefused(await post({ staff_id: STAFF_ID }), 400, "STAFF_SLOT_MISMATCH");
  });

  it("matching staff_id books (contrast)", async () => {
    slotRow = { ...slot, staff_member_id: STAFF_ID };
    const res = await post({ staff_id: STAFF_ID });
    expect(res.status).toBe(200);
    expect(bookingInserts[0].staff_member_id).toBe(STAFF_ID);
  });

  it("no staff_id on a staffed slot books (contrast)", async () => {
    slotRow = { ...slot, staff_member_id: STAFF_ID };
    expect((await post()).status).toBe(200);
  });

  it("a failed rollback delete after a lost claim is logged, response stays 409", async () => {
    slotUpdateRows = [];
    deleteError = { message: "boom" };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await post();
    expect(res.status).toBe(409);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("rollback failed"), expect.anything());
    log.mockRestore();
  });
});
