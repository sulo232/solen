// POST /api/bookings/recurring books the first occurrence itself, so the rule it stores must point
// the cron at the NEXT occurrence (first day + one interval), not the first day again.
// Also covers advanceYmd, the shared interval math the cron uses.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/feature-flags", () => ({
  checkFeatureEnabled: vi.fn(() => Promise.resolve(null)),
  checkUserBanned: vi.fn(() => Promise.resolve(null)),
}));
vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: vi.fn(() => Promise.resolve(null)), bookingLimiter: {} }));
vi.mock("@/lib/email", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/email")>();
  return { ...actual, sendEmail: vi.fn(() => Promise.resolve()) };
});
vi.mock("@/lib/bookings/claim-slot", () => ({
  claimSlot: vi.fn(() => Promise.resolve({ claimed: true, error: null })),
}));

let firstSlot: Record<string, unknown> | null = null;
let ruleInserts: Record<string, unknown>[] = [];

function sessionClient() {
  return {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: "u1", email: "c@example.ch" } } }) },
    from: (table: string) => {
      if (table === "recurring_booking_rules") {
        const b = makeQueryBuilder({ data: { id: "rule1" }, error: null });
        b.insert = vi.fn((row: Record<string, unknown>) => { ruleInserts.push(row); return b; });
        return b;
      }
      if (table === "services") return makeQueryBuilder({ data: { price: 80, name_de: "Schnitt" }, error: null });
      if (table === "profiles") return makeQueryBuilder({ data: { is_first_visit_default: true, locale: "de" }, error: null });
      if (table === "bookings") return makeQueryBuilder({ data: { id: "b1" }, error: null });
      if (table === "salons") return makeQueryBuilder({ data: { name: "Salon A" }, error: null });
      throw new Error(`unexpected session table ${table}`);
    },
  };
}

vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: () => Promise.resolve(sessionClient()),
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      if (table === "availability_slots") return makeQueryBuilder({ data: firstSlot ? [firstSlot] : [], error: null });
      if (table === "salons") return makeQueryBuilder({ data: { owner_id: "owner", is_active: true, listed_on_marketplace: true, is_test: false }, error: null }); // gate read
      throw new Error(`unexpected admin table ${table}`);
    },
  }),
}));

import { POST } from "@/app/api/bookings/recurring/route";
import { advanceYmd } from "@/lib/bookings/recurring-generate";
import { zurichYmd } from "@/lib/time/zurich";

function post(body: Record<string, unknown>) {
  return POST(new NextRequest("http://localhost/api/bookings/recurring", { method: "POST", body: JSON.stringify(body) }));
}
const base = {
  salon_id: "11111111-1111-4111-8111-111111111111",
  service_id: "22222222-2222-4222-8222-222222222222",
};

describe("recurring signup stores the next occurrence, not the first", () => {
  beforeEach(() => { ruleInserts = []; });

  it("weekly: first slot 2026-11-20 -> next_booking_date 2026-11-27", async () => {
    firstSlot = { id: "s1", starts_at: "2026-11-20T09:00:00Z", ends_at: "2026-11-20T10:00:00Z", staff_member_id: "st1", price_override: null };
    const res = await post({ ...base, frequency: "weekly" });
    expect(res.status).toBe(201);
    expect(ruleInserts[0].next_booking_date).toBe("2026-11-27");
  });

  it("Zurich day: a 00:30 Zurich start (23:30Z the day before) counts from the Zurich day", async () => {
    firstSlot = { id: "s1", starts_at: "2026-11-19T23:30:00Z", ends_at: "2026-11-20T00:30:00Z", staff_member_id: "st1", price_override: null };
    const res = await post({ ...base, frequency: "biweekly" });
    expect(res.status).toBe(201);
    expect(ruleInserts[0].next_booking_date).toBe("2026-12-04");
  });

  it("no slot yet: nothing booked, so the cron starts from today", async () => {
    firstSlot = null;
    const res = await post({ ...base, frequency: "weekly" });
    expect(res.status).toBe(201);
    const today = zurichYmd(new Date());
    expect(ruleInserts[0].next_booking_date).toBe(today);
  });
});

describe("advanceYmd", () => {
  it.each([
    ["2026-11-20", "weekly", null, "2026-11-27"],
    ["2026-11-20", "biweekly", null, "2026-12-04"],
    ["2026-11-20", "monthly", null, "2026-12-20"],
    ["2026-11-20", "custom", 10, "2026-11-30"],
    ["2026-11-20", "custom", null, "2026-11-27"],
    ["2026-03-25", "weekly", null, "2026-04-01"], // across the Zurich DST change (2026-03-29)
    ["2026-12-28", "weekly", null, "2027-01-04"],
  ])("%s %s %s -> %s", (ymd, freq, custom, expected) => {
    expect(advanceYmd(ymd, freq, custom)).toBe(expected);
  });
});
