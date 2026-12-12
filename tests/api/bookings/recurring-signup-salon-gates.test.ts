// POST /api/bookings/recurring (signup + first occurrence) must pass the same salon gates as
// POST /api/bookings: hidden salon, online booking off, vacation, deposit/prepay, manual approval.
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

const slot = { id: "s1", starts_at: "2026-11-20T09:00:00Z", ends_at: "2026-11-20T10:00:00Z", staff_member_id: "st1", price_override: null };
const liveSalon = { owner_id: "owner", is_active: true, listed_on_marketplace: true, is_test: false };
let userId = "u1";
let salonRow: Record<string, unknown> = liveSalon;
let viewerRole = "customer";
let ruleInserts: Record<string, unknown>[] = [];
let bookingInserts: Record<string, unknown>[] = [];

vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: () => Promise.resolve({
    auth: { getUser: () => Promise.resolve({ data: { user: { id: userId, email: "c@example.ch" } } }) },
    from: (table: string) => {
      if (table === "recurring_booking_rules") {
        const b = makeQueryBuilder({ data: { id: "rule1" }, error: null });
        b.insert = vi.fn((row: Record<string, unknown>) => { ruleInserts.push(row); return b; });
        return b;
      }
      if (table === "bookings") {
        const b = makeQueryBuilder({ data: { id: "b1" }, error: null });
        b.insert = vi.fn((row: Record<string, unknown>) => { bookingInserts.push(row); return b; });
        return b;
      }
      if (table === "services") return makeQueryBuilder({ data: { price: 80, name_de: "Schnitt" }, error: null });
      if (table === "profiles") return makeQueryBuilder({ data: { is_first_visit_default: true, locale: "de" }, error: null });
      if (table === "salons") return makeQueryBuilder({ data: { name: "Salon A" }, error: null });
      throw new Error(`unexpected session table ${table}`);
    },
  }),
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      if (table === "availability_slots") return makeQueryBuilder({ data: [slot], error: null });
      if (table === "salons") return makeQueryBuilder({ data: salonRow, error: null });
      if (table === "profiles") return makeQueryBuilder({ data: { role: viewerRole }, error: null }); // isViewerAdmin
      throw new Error(`unexpected admin table ${table}`);
    },
  }),
}));

import { POST } from "@/app/api/bookings/recurring/route";

const post = () => POST(new NextRequest("http://localhost/api/bookings/recurring", {
  method: "POST",
  body: JSON.stringify({ salon_id: "11111111-1111-4111-8111-111111111111", service_id: "22222222-2222-4222-8222-222222222222", frequency: "weekly" }),
}));

async function expectRefused(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect((await res.json()).code).toBe(code);
  expect(ruleInserts).toHaveLength(0);
  expect(bookingInserts).toHaveLength(0);
}

describe("recurring signup applies the salon booking gates", () => {
  beforeEach(() => { userId = "u1"; salonRow = liveSalon; viewerRole = "customer"; ruleInserts = []; bookingInserts = []; });

  it("open salon: rule + confirmed first booking (contrast case)", async () => {
    const res = await post();
    expect(res.status).toBe(201);
    expect(ruleInserts).toHaveLength(1);
    expect(bookingInserts[0].status).toBe("confirmed");
  });

  it.each([{ is_active: false }, { listed_on_marketplace: false }, { is_test: true }])("hidden salon %j -> 404 for a stranger, nothing created", async (hidden) => {
    salonRow = { ...liveSalon, ...hidden };
    await expectRefused(await post(), 404, "SALON_NOT_FOUND");
  });

  it("hidden salon: the owner still gets through; so does an admin", async () => {
    salonRow = { ...liveSalon, is_active: false };
    userId = "owner";
    expect((await post()).status).toBe(201);
    userId = "u1"; viewerRole = "admin"; ruleInserts = []; bookingInserts = [];
    expect((await post()).status).toBe(201);
    expect(bookingInserts).toHaveLength(1);
  });

  it("online booking off -> 403", async () => {
    salonRow = { ...liveSalon, online_booking_enabled: false };
    await expectRefused(await post(), 403, "ONLINE_BOOKING_DISABLED");
  });

  it("first slot inside the vacation range -> 403; the day after it is fine", async () => {
    salonRow = { ...liveSalon, vacation_start: "2026-11-18", vacation_end: "2026-11-20" };
    await expectRefused(await post(), 403, "SALON_ON_VACATION");
    salonRow = { ...liveSalon, vacation_start: "2026-11-10", vacation_end: "2026-11-19" };
    expect((await post()).status).toBe(201);
  });

  it.each(["deposit", "prepay"])("%s salon -> 400 (recurring has no payment step)", async (mode) => {
    salonRow = { ...liveSalon, payment_mode: mode };
    await expectRefused(await post(), 400, "ONLINE_PAYMENT_REQUIRED");
  });

  it("manual_approval salon: first booking starts pending_approval", async () => {
    salonRow = { ...liveSalon, booking_confirmation_mode: "manual_approval" };
    expect((await post()).status).toBe(201);
    expect(bookingInserts[0].status).toBe("pending_approval");
  });
});
