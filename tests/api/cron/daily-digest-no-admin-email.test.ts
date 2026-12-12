// daily-digest without ADMIN_EMAIL must be a failed run (withCronRun: non-empty errors -> 500).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

let adminEmail: string | undefined;
vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret", ADMIN_EMAIL: adminEmail }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/error-report", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({ from: () => makeQueryBuilder({ data: [], error: null, count: 0 }) }),
}));

import { GET } from "@/app/api/cron/daily-digest/route";
import { sendEmail } from "@/lib/email";

const run = () => GET(new NextRequest("http://localhost/api/cron/daily-digest", { headers: { authorization: "Bearer secret" } }));

beforeEach(() => { vi.clearAllMocks(); });

describe("daily-digest ADMIN_EMAIL", () => {
  it("unset: failed run (500, ok false), nothing sent", async () => {
    adminEmail = undefined;
    const res = await run();
    expect(res.status).toBe(500);
    expect((await res.json()).ok).toBe(false);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("set: digest is sent as before (contrast)", async () => {
    adminEmail = "founder@example.ch";
    const res = await run();
    expect(res.status).toBe(200);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });
});
