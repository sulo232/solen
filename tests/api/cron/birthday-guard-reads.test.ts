// birthday-messages: a failed sent-once or prefs read stops the run red before any email;
// a failed sent-once marker insert is reported (the next run would re-send).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_name: string, fn: () => Promise<unknown>) => Response.json(await fn()),
}));
const sendEmail = vi.fn(async () => undefined);
vi.mock("@/lib/email", () => ({ sendEmail: (...a: unknown[]) => sendEmail(...(a as [])), platformBirthdayEmail: () => ({}) }));

const fail = { message: "boom" };
let sentRead: { message: string } | null;
let prefRead: { message: string } | null;
let insertErr: { message: string } | null;
vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      if (table === "profiles")
        return makeQueryBuilder({ data: [{ id: "u1", display_name: "A", date_of_birth: "1990-11-22", email: "a@x.ch", locale: "de" }], error: null });
      if (table === "notification_preferences")
        return makeQueryBuilder({ data: prefRead ? null : [{ user_id: "u1", deals_enabled: true }], error: prefRead });
      const n = makeQueryBuilder({ data: sentRead ? null : [], error: sentRead });
      n.insert = vi.fn(() => makeQueryBuilder({ data: null, error: insertErr }));
      return n;
    },
  }),
}));

import { GET } from "@/app/api/cron/birthday-messages/route";
const run = async () => (await GET(new NextRequest("http://localhost/api/cron/birthday-messages", { headers: { authorization: "Bearer secret" } }))).json();

beforeEach(() => {
  sentRead = prefRead = insertErr = null;
  sendEmail.mockClear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-22T08:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("birthday-messages guard reads", () => {
  it("control: sends once with no errors", async () => {
    const body = await run();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(body.errors).toEqual([]);
  });

  it.each([["sent-once", () => (sentRead = fail)], ["prefs", () => (prefRead = fail)]])(
    "%s read error: no email, error reported",
    async (_n, arm) => {
      arm();
      const body = await run();
      expect(sendEmail).not.toHaveBeenCalled();
      expect(body.errors.join(" ")).toContain("boom");
    },
  );

  it("marker insert error is reported", async () => {
    insertErr = fail;
    const body = await run();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(body.errors.join(" ")).toContain("boom");
  });
});
