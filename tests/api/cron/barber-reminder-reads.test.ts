// barber-smart-reminders: a failed guard read (future bookings, last week's reminder note) must
// not text the customer; it and a failed reminder-note insert are reported (red run).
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
const cuts = [40, 70, 100].map((d) => new Date(Date.now() - d * DAY).toISOString()); // overdue
let failTable: string | null = null;
let insertError: { message: string } | null = null;
const res = (table: string, data: unknown) => {
  const b = makeQueryBuilder(failTable === table ? { data: null, error: { message: `${table} boom` } } : ({ data, error: null } as any));
  b.contains = vi.fn(() => b);
  b.insert = vi.fn(() => makeQueryBuilder({ data: null, error: insertError }));
  return b;
};

vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    auth: { admin: { getUserById: () => Promise.resolve({ data: { user: { phone: "+41790000000" } } }) } },
    from: (table: string) => {
      if (table === "salons") return res(table, [{ id: "s1", name: "Cuts" }]);
      if (table === "barber_cut_history") return res(table, cuts.map((c) => ({ customer_id: "c1", created_at: c })));
      if (table === "profiles") return res(table, [{ id: "c1", display_name: "Max", notification_sms: true }]);
      if (table === "notification_preferences") return res(table, [{ user_id: "c1", deals_enabled: true, rebooking_enabled: null }]);
      return res(table, []); // bookings, client_notes
    },
  }),
}));

import { GET } from "@/app/api/cron/barber-smart-reminders/route";
const run = async () =>
  (await GET(new NextRequest("http://localhost/api/cron/barber-smart-reminders", { headers: { authorization: "Bearer secret" } }))).json();

beforeEach(() => { failTable = null; insertError = null; sendSMS.mockClear(); });

describe("barber-smart-reminders read errors", () => {
  it("control: texts the overdue opted-in customer, no errors", async () => {
    const body = await run();
    expect(sendSMS).toHaveBeenCalledTimes(1);
    expect(body.errors).toEqual([]);
  });

  it.each(["salons", "bookings", "client_notes", "profiles", "notification_preferences"])("%s read error: no SMS, error reported", async (table) => {
    failTable = table;
    const body = await run();
    expect(sendSMS).not.toHaveBeenCalled();
    expect(body.errors.join(" ")).toContain(`${table} boom`);
  });

  it("reminder-note insert error is reported", async () => {
    insertError = { message: "insert boom" };
    const body = await run();
    expect(body.errors.join(" ")).toContain("insert boom");
  });
});
