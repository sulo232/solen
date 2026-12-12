// review-prompt: if the review_prompt_sent batch update fails after the emails went out, the
// next hourly run would re-send them, so the failure must reach `errors` (run goes red).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/env", () => ({
  getServerEnv: () => ({ CRON_SECRET: "secret", RESEND_API_KEY: "k" }),
  getAppUrl: () => "https://solen.test",
}));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_name: string, fn: () => Promise<unknown>) => Response.json(await fn()),
}));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(() => Promise.resolve()), tipPromptEmail: vi.fn(() => ({ subject: "", html: "" })) }));
vi.mock("@/lib/notifications", () => ({ sendNotification: vi.fn(() => Promise.resolve()) }));

let updateError: { message: string } | null = null;
const booking = {
  id: "b1", user_id: "u1", salon_id: "s1", starts_at: "2026-11-20T10:00:00Z", completed_at: "2026-11-20T11:00:00Z",
  status: "completed", review_prompt_sent: false,
  salons: { name: "S", slug: "s", google_place_id: null, stripe_account_id: null },
  staff_members: null,
  profiles: { display_name: "A", banned_at: null, locale: "de", email: "a@x.ch" },
};
vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      const b = makeQueryBuilder({ data: table === "bookings" ? [booking] : [], error: null });
      if (table === "bookings") b.update = vi.fn(() => makeQueryBuilder({ data: null, error: updateError }));
      return b;
    },
  }),
}));

import { GET } from "@/app/api/cron/review-prompt/route";
const run = async () =>
  (await GET(new NextRequest("http://localhost/api/cron/review-prompt", { headers: { authorization: "Bearer secret" } }))).json();

beforeEach(() => { updateError = null; });

describe("review-prompt review_prompt_sent update", () => {
  it("control: prompt sent, update ok, no errors", async () => {
    const body = await run();
    expect(body.sent).toBe(1);
    expect(body.errors).toEqual([]);
  });
  it("update fails: reported in errors", async () => {
    updateError = { message: "flag boom" };
    const body = await run();
    expect(body.sent).toBe(1);
    expect(body.errors.join(" ")).toContain("flag boom");
  });
});
