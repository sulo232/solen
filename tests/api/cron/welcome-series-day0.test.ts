// welcome-series day 0: the job runs at 10:00 UTC, so a signup at 15:00 the day before must be
// caught (last-24h window), and the notifications sent-once guard must stop a second send.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_name: string, fn: () => Promise<unknown>) => Response.json(await fn()),
}));
const sendEmail = vi.fn(() => Promise.resolve());
vi.mock("@/lib/email", () => ({ sendEmail: (...a: unknown[]) => (sendEmail as any)(...a) }));
vi.mock("@/lib/email-templates/welcome-series", () => ({
  welcomeDay0: (to: string) => ({ to }), welcomeDay3: (to: string) => ({ to }), welcomeDay7: (to: string) => ({ to }),
}));

let profiles = [{ id: "p1", display_name: "A", locale: "de", email: "a@x.ch", banned_at: null, is_suspended: false, created_at: "2026-11-21T15:00:00Z" }];
const fixture = profiles;
let sentRows: { user_id: string; type: string }[] = [];

// Chain that applies .gte/.lt on created_at, so the window decides who matches.
vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      if (table === "profiles") {
        let lo = "", hi = "~";
        const c: any = {};
        c.select = () => c; c.eq = () => c;
        c.gte = (_: string, v: string) => { lo = v; return c; };
        c.lt = (_: string, v: string) => { hi = v; return c; };
        c.then = (ok: any, bad: any) =>
          Promise.resolve({ data: profiles.filter((p) => p.created_at >= lo && p.created_at < hi), error: null }).then(ok, bad);
        return c;
      }
      if (table === "notifications") {
        return {
          select: () => { const c: any = { eq: () => c, in: () => c, then: (ok: any, bad: any) => Promise.resolve({ data: sentRows, error: null }).then(ok, bad) }; return c; },
          insert: (rows: any[]) => { sentRows.push(...rows); return Promise.resolve({ error: null }); },
        };
      }
      const c: any = { select: () => c, in: () => c, then: (ok: any, bad: any) => Promise.resolve({ data: [], error: null }).then(ok, bad) };
      return c;
    },
  }),
}));

import { GET } from "@/app/api/cron/welcome-series/route";
const run = async () =>
  (await GET(new NextRequest("http://localhost/api/cron/welcome-series", { headers: { authorization: "Bearer secret" } }))).json();

beforeEach(() => { profiles = fixture; sentRows = []; sendEmail.mockClear(); vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-22T10:00:00Z")); });
afterEach(() => vi.useRealTimers());

describe("welcome-series day 0", () => {
  it("signup at 15:00 the previous day gets day 0, and the next run does not send it again", async () => {
    expect((await run()).day0).toBe(1);
    vi.setSystemTime(new Date("2026-11-22T10:30:00Z")); // overlapping window, same profile
    expect((await run()).day0).toBe(0);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("delayed runs (10:05, then 10:50 next day): a 10:20 signup between them gets exactly one day 0", async () => {
    profiles = [{ ...fixture[0], created_at: "2026-11-22T10:20:00Z" }];
    vi.setSystemTime(new Date("2026-11-22T10:05:00Z"));
    const first = await run();
    vi.setSystemTime(new Date("2026-11-23T10:50:00Z"));
    const second = await run();
    expect(first.day0 + second.day0).toBe(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("contrast: a signup 3 days ago gets no day 0", async () => {
    profiles = [{ ...fixture[0], created_at: "2026-11-19T10:00:00Z" }];
    expect((await run()).day0).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
