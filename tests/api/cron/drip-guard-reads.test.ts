// welcome-series and salon-onboarding: a failed sent-once guard read must not re-send the
// day-group; it is skipped and reported (withCronRun turns that red).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_name: string, fn: () => Promise<unknown>) => Response.json(await fn()),
}));
const sendEmail = vi.fn(async (_p: unknown) => undefined);
vi.mock("@/lib/email", async (orig) => ({ ...(await orig<Record<string, unknown>>()), sendEmail: (p: unknown) => sendEmail(p) }));
vi.mock("@/lib/email-templates/welcome-series", () => ({
  welcomeDay0: (to: string) => ({ to }), welcomeDay3: (to: string) => ({ to }), welcomeDay7: (to: string) => ({ to }),
}));

let sentError: { message: string } | null = null;
vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      if (table === "salons")
        return makeQueryBuilder({ data: [{ id: "s1", owner_id: "o1", name: "S", cover_photo_url: null, description_de: null }], error: null });
      if (table === "profiles")
        return makeQueryBuilder({
          data: [{ id: "o1", display_name: "A", locale: "de", email: "a@x.ch", banned_at: null, is_suspended: false, notification_email: true }],
          error: null,
        });
      if (table === "notification_preferences") return makeQueryBuilder({ data: [{ user_id: "o1", deals_enabled: true }], error: null });
      if (table === "notifications") {
        const b = makeQueryBuilder({ data: sentError ? null : [], error: sentError });
        b.insert = vi.fn(() => makeQueryBuilder({ data: null, error: null }));
        return b;
      }
      return makeQueryBuilder({ data: [], error: null });
    },
  }),
}));

const run = async (name: string) => {
  const { GET } = await import(`@/app/api/cron/${name}/route`);
  return (await GET(new NextRequest(`http://localhost/api/cron/${name}`, { headers: { authorization: "Bearer secret" } }))).json();
};

beforeEach(() => { sentError = null; sendEmail.mockClear(); });

describe.each(["welcome-series", "salon-onboarding"])("%s sent-once guard", (name) => {
  it("control: sends with no errors", async () => {
    const body = await run(name);
    expect(sendEmail).toHaveBeenCalled();
    expect(body.errors).toEqual([]);
  });

  it("guard read error: sends nothing and reports it", async () => {
    sentError = { message: "guard boom" };
    const body = await run(name);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(body.errors.join(" ")).toContain("guard boom");
  });
});
