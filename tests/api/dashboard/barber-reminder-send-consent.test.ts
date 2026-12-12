// barber-reminders/send: the promo email is skipped for a client without the marketing opt-in.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/feature-flags", () => ({
  checkFeatureEnabled: vi.fn(() => Promise.resolve(null)),
  checkUserBanned: vi.fn(() => Promise.resolve(null)),
}));
vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: vi.fn(() => Promise.resolve(null)), generalLimiter: {} }));
vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ RESEND_API_KEY: "k" }) }));
vi.mock("@/lib/auth/require", () => ({ requireSalonAccess: vi.fn(() => Promise.resolve({ ok: true })) }));
const sendEmail = vi.fn(() => Promise.resolve());
vi.mock("@/lib/email", () => ({ sendEmail: (...a: unknown[]) => (sendEmail as any)(...a) }));

let prefs: { deals_enabled: boolean | null; rebooking_enabled: boolean | null } | null = null;
let notificationEmail: boolean | null = true;
const ok = (data: unknown) => makeQueryBuilder({ data, error: null } as any);

vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: () =>
    Promise.resolve({ auth: { getUser: () => Promise.resolve({ data: { user: { id: "owner" } } }) } }),
  createAdminSupabaseClient: () => ({
    auth: { admin: { getUserById: () => Promise.resolve({ data: { user: { email: "c@x.ch" } } }) } },
    from: (table: string) => {
      if (table === "salons") return ok({ id: "s1", name: "Cuts" });
      if (table === "bookings") return ok({ id: "b1" });
      if (table === "profiles") return ok({ notification_email: notificationEmail });
      if (table === "notification_preferences") return ok(prefs);
      if (table === "public_profiles") return ok({ display_name: "Max" });
      return ok(null); // client_notes
    },
  }),
}));

import { POST } from "@/app/api/dashboard/barber-reminders/send/route";

const U = "11111111-1111-4111-8111-111111111111";
const post = () =>
  POST(new NextRequest("http://localhost/api/dashboard/barber-reminders/send", {
    method: "POST",
    body: JSON.stringify({ client_id: U, salon_id: U }),
  }));

describe("barber-reminders/send consent", () => {
  beforeEach(() => {
    sendEmail.mockClear();
    notificationEmail = true;
    prefs = { deals_enabled: true, rebooking_enabled: null };
  });

  it("skips a recipient without the marketing opt-in and reports it", async () => {
    for (const p of [null, { deals_enabled: false, rebooking_enabled: null }]) {
      prefs = p;
      const res = await post();
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ sent: false, skipped: "no_marketing_consent" });
    }
    notificationEmail = false;
    prefs = { deals_enabled: true, rebooking_enabled: null };
    expect((await post()).status).toBe(409);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends to an opted-in recipient", async () => {
    const res = await post();
    expect(await res.json()).toEqual({ sent: true });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });
});
