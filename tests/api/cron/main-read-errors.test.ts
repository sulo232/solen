// no-show, release-payments, birthday-messages: a failed main read must reach `errors`
// (withCronRun turns that red), not report a green run that processed nothing.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_name: string, fn: () => Promise<unknown>) => Response.json(await fn()),
  ALL_DECLINED_SYMPTOM_FLOOR: 5,
}));
vi.mock("@/lib/stripe", () => ({ getStripe: () => ({ paymentIntents: {}, paymentMethods: {} }) }));
vi.mock("@/lib/email", async (orig) => ({ ...(await orig<Record<string, unknown>>()), sendEmail: vi.fn() }));

let readError: { message: string } | null = null;
vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: () => makeQueryBuilder({ data: readError ? null : [], error: readError }),
  }),
}));

const run = async (name: string) => {
  const { GET } = await import(`@/app/api/cron/${name}/route`);
  const res = await GET(new NextRequest(`http://localhost/api/cron/${name}`, { headers: { authorization: "Bearer secret" } }));
  return res.json();
};

beforeEach(() => { readError = null; });

describe.each(["no-show", "release-payments", "birthday-messages"])("%s main read", (name) => {
  it("control: an empty read is a clean run", async () => {
    const body = await run(name);
    expect(body.errors ?? []).toEqual([]);
  });

  it("read error: reported in errors", async () => {
    readError = { message: "read boom" };
    const body = await run(name);
    expect((body.errors ?? []).join(" ")).toContain("read boom");
  });
});
