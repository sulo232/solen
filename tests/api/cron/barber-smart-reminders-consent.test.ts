// barber-smart-reminders: the promotional rebooking SMS needs the marketing opt-in, and a client
// whose next visit is not due yet (beyond the 2-day lead) gets no reminder at all.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_n: string, fn: () => Promise<unknown>) => Response.json(await fn()),
}));
vi.mock("@/lib/feature-flags", () => ({ checkFeatureEnabled: vi.fn(() => Promise.resolve(null)) }));
const sendSMS = vi.fn(() => Promise.resolve(true));
vi.mock("@/lib/sms", () => ({ sendSMS: (...a: unknown[]) => (sendSMS as any)(...a) }));

const DAY = 86_400_000;
let cutDates: Date[] = [];
let prefs: { user_id: string; deals_enabled: boolean | null; rebooking_enabled: boolean | null }[] = [];
const ok = (data: unknown) => {
  const b = makeQueryBuilder({ data, error: null } as any);
  b.contains = vi.fn(() => b); // not in the shared stub
  return b;
};

vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    auth: { admin: { getUserById: () => Promise.resolve({ data: { user: { phone: "+41790000000" } } }) } },
    from: (table: string) => {
      if (table === "salons") return ok([{ id: "s1", name: "Cuts" }]);
      if (table === "barber_cut_history")
        return ok(cutDates.map((d) => ({ customer_id: "c1", created_at: d.toISOString() })));
      if (table === "bookings") return ok([]);
      if (table === "profiles") return ok([{ id: "c1", display_name: "Max", notification_sms: true }]);
      if (table === "notification_preferences") return ok(prefs);
      return ok([]); // client_notes
    },
  }),
}));

import { GET } from "@/app/api/cron/barber-smart-reminders/route";

/** Cuts every 30 days, the latest one `daysSinceLast` ago, so the next visit is due in (30 - daysSinceLast) days. */
function cutsWithLastAgo(daysSinceLast: number) {
  cutDates = [0, 30, 60].map((g) => new Date(Date.now() - (daysSinceLast + g) * DAY));
}
const run = async () =>
  (await (await GET(new NextRequest("http://localhost/api/cron/barber-smart-reminders", { headers: { authorization: "Bearer secret" } }))).json()) as {
    smsSent: number;
    remindersCreated: number;
  };

describe("barber-smart-reminders consent and due window", () => {
  beforeEach(() => {
    sendSMS.mockClear();
    prefs = [{ user_id: "c1", deals_enabled: true, rebooking_enabled: null }];
    cutsWithLastAgo(40); // overdue by ~10 days
  });

  it("sends no SMS to a customer without the marketing opt-in", async () => {
    prefs = [];
    await run();
    expect(sendSMS).not.toHaveBeenCalled();
    prefs = [{ user_id: "c1", deals_enabled: false, rebooking_enabled: null }];
    await run();
    expect(sendSMS).not.toHaveBeenCalled();
  });

  it("still sends to an opted-in customer", async () => {
    expect((await run()).smsSent).toBe(1);
    expect(sendSMS).toHaveBeenCalledTimes(1);
  });

  it("does not remind a client whose next visit is 10 days away", async () => {
    cutsWithLastAgo(20);
    const r = await run();
    expect(r.remindersCreated).toBe(0);
    expect(sendSMS).not.toHaveBeenCalled();
  });

  it("reminds a client due tomorrow", async () => {
    cutsWithLastAgo(29);
    expect((await run()).remindersCreated).toBe(1);
  });

  it("names the weeks since the last visit, not the average cycle", async () => {
    // cuts every 28 days (4-week cycle), last one 42 days (6 weeks) ago
    cutDates = [0, 28, 56].map((g) => new Date(Date.now() - (42 + g) * DAY));
    await run();
    expect(sendSMS.mock.calls[0]).toEqual([expect.any(String), expect.stringContaining("vor 6 Wochen")]);
  });
});
