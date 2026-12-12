// The recurring cron looks for a slot on the rule's Zurich calendar day, never one that already started.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn(async () => {}),
  recurringConfirmation: (to: string) => ({ to }),
  recurringFailed: (to: string) => ({ to }),
}));
vi.mock("@/lib/bookings/claim-slot", () => ({ claimSlot: vi.fn(async () => ({ claimed: true, error: null })) }));
vi.mock("@/lib/salon-visibility", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/salon-visibility")>()),
  isViewerAdmin: vi.fn(async () => false),
}));

import { generateRecurringBookings } from "@/lib/bookings/recurring-generate";

let ruleDate = "2026-11-20";
let slotFilters: [string, string, unknown][] = [];
let ruleFilters: [string, string, unknown][] = [];

function admin() {
  return {
    from: (table: string) => {
      const data: Record<string, unknown> = {
        recurring_booking_rules: [{ id: "r1", user_id: "u1", salon_id: "s1", service_id: "svc1", staff_member_id: null, frequency: "weekly", custom_interval_days: null, next_booking_date: ruleDate }],
        salons: [{ id: "s1", name: "Open", is_active: true, listed_on_marketplace: true, is_test: false, owner_id: "o" }],
        services: [{ id: "svc1", name_de: "Schnitt", price: 80 }],
        profiles: [{ id: "u1", email: null, locale: "de" }],
        availability_slots: [],
      };
      const b = makeQueryBuilder({ data: data[table] ?? null, error: null });
      const log = table === "availability_slots" ? slotFilters : table === "recurring_booking_rules" ? ruleFilters : null;
      for (const op of ["gte", "lte", "lt"] as const) {
        b[op] = vi.fn((col: string, v: unknown) => { log?.push([op, col, v]); return b; });
      }
      return b;
    },
  } as never;
}

describe("recurring slot window", () => {
  beforeEach(() => { slotFilters = []; ruleFilters = []; vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("future date: whole Zurich day (23:00Z the day before to 23:00Z)", async () => {
    vi.setSystemTime(new Date("2026-11-17T12:00:00Z"));
    ruleDate = "2026-11-20";
    await generateRecurringBookings(admin());
    expect(slotFilters).toEqual([["gte", "starts_at", "2026-11-19T23:00:00.000Z"], ["lt", "starts_at", "2026-11-20T23:00:00.000Z"]]);
  });

  it("today: starts from now, so a slot earlier today is never booked", async () => {
    vi.setSystemTime(new Date("2026-11-17T12:00:00Z"));
    ruleDate = "2026-11-17";
    await generateRecurringBookings(admin());
    expect(slotFilters).toEqual([["gte", "starts_at", "2026-11-17T12:00:00.000Z"], ["lt", "starts_at", "2026-11-17T23:00:00.000Z"]]);
  });

  it("summer time: the Zurich day starts 22:00Z", async () => {
    vi.setSystemTime(new Date("2026-07-01T08:00:00Z"));
    ruleDate = "2026-07-03";
    await generateRecurringBookings(admin());
    expect(slotFilters).toEqual([["gte", "starts_at", "2026-07-02T22:00:00.000Z"], ["lt", "starts_at", "2026-07-03T22:00:00.000Z"]]);
  });

  it("rule horizon counts seven Zurich days (00:30 Zurich is already the next day)", async () => {
    vi.setSystemTime(new Date("2026-11-17T23:30:00Z"));
    await generateRecurringBookings(admin());
    expect(ruleFilters).toContainEqual(["lte", "next_booking_date", "2026-11-25"]);
  });
});
