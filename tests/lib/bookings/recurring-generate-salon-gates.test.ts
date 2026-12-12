// The daily recurring cron must pass the same salon gates as POST /api/bookings before booking an occurrence.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

const sent = vi.hoisted(() => [] as { kind: string; to: string }[]);
vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn(async (p: { kind: string; to: string }) => { sent.push(p); }),
  recurringConfirmation: (to: string) => ({ kind: "confirmed", to }),
  recurringFailed: (to: string) => ({ kind: "failed", to }),
}));
vi.mock("@/lib/bookings/claim-slot", () => ({
  claimSlot: vi.fn(() => Promise.resolve({ claimed: true, error: null })),
}));
vi.mock("@/lib/salon-visibility", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/salon-visibility")>()),
  isViewerAdmin: vi.fn(async () => false),
}));

import { generateRecurringBookings } from "@/lib/bookings/recurring-generate";
import { isViewerAdmin } from "@/lib/salon-visibility";

const slot = { id: "slot1", starts_at: "2026-11-20T09:00:00Z", ends_at: "2026-11-20T10:00:00Z", staff_member_id: "st1", price_override: null };
const live = { is_active: true, listed_on_marketplace: true, is_test: false, owner_id: "owner" };
const salons = [
  { id: "sal-hidden", name: "Hidden", ...live, is_active: false },
  { id: "sal-prepay", name: "Prepay", ...live, payment_mode: "prepay" },
  { id: "sal-vacation", name: "Vacation", ...live, vacation_start: "2026-11-18", vacation_end: "2026-11-22" },
  { id: "sal-off", name: "Off", ...live, online_booking_enabled: false },
  { id: "sal-ok", name: "Open", ...live },
  { id: "sal-manual", name: "Manual", ...live, booking_confirmation_mode: "manual_approval" },
];
const rules = salons.map((s) => ({
  id: `rule-${s.id}`, user_id: `user-${s.id}`, salon_id: s.id, service_id: "svc1", staff_member_id: null,
  frequency: "weekly", custom_interval_days: null, next_booking_date: "2026-11-20",
}));

let updates: { table: string; payload: Record<string, unknown>; id: unknown }[] = [];
let bookingInserts: Record<string, unknown>[] = [];

function admin(salonRows: unknown[] | null = salons, salonsError: { message: string } | null = null, ruleUpdateError: { message: string } | null = null) {
  return {
    from: (table: string) => {
      const data: Record<string, unknown> = {
        recurring_booking_rules: rules,
        salons: salonRows,
        services: [{ id: "svc1", name_de: "Schnitt", price: 80 }],
        profiles: rules.map((r) => ({ id: r.user_id, email: `${r.user_id}@example.ch`, locale: "de", is_first_visit_default: false })),
        availability_slots: [slot],
        bookings: { id: "b1" },
      };
      const b = makeQueryBuilder({ data: data[table] ?? null, error: table === "salons" ? salonsError : null });
      let pending: Record<string, unknown> | null = null;
      b.update = vi.fn((payload: Record<string, unknown>) => { pending = payload; return b; });
      b.eq = vi.fn((col: string, v: unknown) => {
        if (pending && col === "id") {
          updates.push({ table, payload: pending, id: v });
          if (ruleUpdateError && table === "recurring_booking_rules") return Promise.resolve({ data: null, error: ruleUpdateError });
        }
        return b;
      });
      b.insert = vi.fn((row: Record<string, unknown>) => { if (table === "bookings") bookingInserts.push(row); return b; });
      return b;
    },
  } as never;
}
const updateFor = (ruleId: string) => updates.find((u) => u.table === "recurring_booking_rules" && u.id === ruleId)?.payload;
const bookingFor = (salonId: string) => bookingInserts.find((r) => r.salon_id === salonId);

describe("recurring cron applies the salon booking gates", () => {
  beforeEach(() => { updates = []; bookingInserts = []; sent.length = 0; });

  it("hidden and prepay salons: nothing booked, rule deactivated (not advanced), no email", async () => {
    const res = await generateRecurringBookings(admin());
    for (const id of ["sal-hidden", "sal-prepay"]) {
      expect(bookingFor(id)).toBeUndefined();
      expect(updateFor(`rule-${id}`)).toEqual({ is_active: false });
      expect(sent.find((m) => m.to === `user-${id}@example.ch`)).toBeUndefined();
    }
    expect(res.errors).toContain("rule rule-sal-hidden: SALON_NOT_FOUND");
    expect(res.errors).toContain("rule rule-sal-prepay: ONLINE_PAYMENT_REQUIRED");
  });

  it("vacation and online-off salons: nothing booked, failure email, date advanced, rule stays active", async () => {
    const res = await generateRecurringBookings(admin());
    for (const id of ["sal-vacation", "sal-off"]) {
      expect(bookingFor(id)).toBeUndefined();
      expect(updateFor(`rule-${id}`)).toEqual({ next_booking_date: "2026-11-27" });
      expect(sent.filter((m) => m.to === `user-${id}@example.ch`).map((m) => m.kind)).toEqual(["failed"]);
    }
    expect(res.errors).toContain("rule rule-sal-vacation: SALON_ON_VACATION");
    expect(res.errors).toContain("rule rule-sal-off: ONLINE_BOOKING_DISABLED");
  });

  it("open salon books confirmed; manual-approval salon books pending_approval; counts add up", async () => {
    const res = await generateRecurringBookings(admin());
    expect(bookingFor("sal-ok")?.status).toBe("confirmed");
    expect(bookingFor("sal-manual")?.status).toBe("pending_approval");
    expect(updateFor("rule-sal-ok")).toEqual({ next_booking_date: "2026-11-27" });
    expect(sent.filter((m) => m.to === "user-sal-ok@example.ch").map((m) => m.kind)).toEqual(["confirmed"]);
    expect(res).toMatchObject({ processed: 6, booked: 2, failed: 4 });
  });

  it("a salon row that did not load is a failure, never an ungated booking", async () => {
    const res = await generateRecurringBookings(admin([]));
    expect(bookingInserts).toHaveLength(0);
    expect(res.failed).toBe(6);
    expect(updates).toHaveLength(0);
  });

  it("salons read error: nothing booked, the DB error itself is reported", async () => {
    const res = await generateRecurringBookings(admin(null, { message: "db down" }));
    expect(bookingInserts).toHaveLength(0);
    expect(updates).toHaveLength(0);
    expect(res.errors.join(" ")).toContain("db down");
  });

  it("a failed date advance (after booking or after a refused date) turns the run red", async () => {
    const res = await generateRecurringBookings(admin(salons, null, { message: "db down" }));
    expect(res.errors).toContain("rule rule-sal-ok: advance after booking failed: db down");
    expect(res.errors).toContain("rule rule-sal-vacation: advance failed: db down");
  });

  it("hidden salon and the admin-role read fails: reported, rule untouched (not deactivated, not advanced, no email) so the next run retries", async () => {
    vi.mocked(isViewerAdmin).mockRejectedValueOnce(new Error("admin role read failed: db down"));
    const res = await generateRecurringBookings(admin());
    expect(bookingFor("sal-hidden")).toBeUndefined();
    expect(updateFor("rule-sal-hidden")).toBeUndefined();
    expect(sent.find((m) => m.to === "user-sal-hidden@example.ch")).toBeUndefined();
    expect(res.errors.join(" ")).toContain("rule rule-sal-hidden: salon gate failed, rule left for retry: admin role read failed: db down");
    expect(res.errors).not.toContain("rule rule-sal-hidden: SALON_NOT_FOUND");
    // the other rules in the same run are unaffected
    expect(bookingFor("sal-ok")?.status).toBe("confirmed");
  });
});
