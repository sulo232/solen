// Freeze, warn (3rd strike) and reject all deactivate a salon and cancel + refund its live bookings.
// When that cascade leaves bookings live or unrefunded, the admin must get a failure, not ok:true.
// Reject is the dashboard "Freeze" button on live salons, so it must run the same cascade.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";
import type { SuspendSalonResult } from "@/lib/bookings/suspend-salon";

const clean: SuspendSalonResult = { cancelled: 2, refunded: 2, refundFailures: 0, raceSkipped: 0, errors: [] };
let suspend: SuspendSalonResult = clean;
const cascade = vi.fn(() => Promise.resolve(suspend));
vi.mock("@/lib/bookings/suspend-salon", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/bookings/suspend-salon")>()),
  cancelAndRefundSalonBookings: (...a: unknown[]) => cascade(...(a as [])),
}));
vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: vi.fn(() => Promise.resolve(null)), adminLimiter: {} }));
vi.mock("@/lib/audit", () => ({ logAuditEvent: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/notifications", () => ({ sendNotification: vi.fn(() => Promise.resolve()) }));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(() => Promise.resolve((k: string) => k)) }));
vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: () => Promise.resolve({
    auth: { getUser: () => Promise.resolve({ data: { user: { id: "admin-1" } } }) },
    from: () => makeQueryBuilder({ data: { role: "admin" }, error: null }),
  }),
  createAdminSupabaseClient: () => ({
    from: () => makeQueryBuilder({ data: { name: "Salon", owner_id: "owner-1", warning_count: 2 }, error: null }),
    auth: { admin: { getUserById: () => Promise.resolve({ data: { user: { email: "o@example.test" } } }) } },
  }),
}));

import { POST as freeze } from "@/app/api/admin/salons/[id]/freeze/route";
import { POST as warn } from "@/app/api/admin/salons/[id]/warn/route";
import { PATCH as reject } from "@/app/api/admin/salons/[id]/reject/route";

const call = (fn: any, method: string) =>
  fn(new NextRequest("http://localhost/x", { method, body: JSON.stringify({ reason: "fraud reports" }) }),
    { params: Promise.resolve({ id: "salon-1" }) });

const routes: [string, any, string][] = [["freeze", freeze, "POST"], ["warn (3rd strike)", warn, "POST"], ["reject", reject, "PATCH"]];

beforeEach(() => { suspend = clean; cascade.mockClear(); });

describe.each(routes)("%s", (_name, fn, method) => {
  it("clean cascade: 200 ok", async () => {
    const res = await call(fn, method);
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(true);
    expect(cascade).toHaveBeenCalledTimes(1);
  });
  it("bookings left live: 500 SUSPEND_INCOMPLETE, not ok", async () => {
    suspend = { ...clean, errors: ["salon salon-1: live booking read failed: boom"] };
    const res = await call(fn, method);
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body).toMatchObject({ ok: false, code: "SUSPEND_INCOMPLETE", deactivated: true });
    expect(body.errors).toHaveLength(1);
  });
  it("a refund failed: 500 with the failure count", async () => {
    suspend = { ...clean, refunded: 1, refundFailures: 1 };
    const res = await call(fn, method);
    expect(res.status).toBe(500);
    expect((await res.json()).refundFailures).toBe(1);
  });
});
