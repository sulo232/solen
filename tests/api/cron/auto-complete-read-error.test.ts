// auto-complete: a failed booking read must reach `errors` (withCronRun turns that red), not a
// green completed:0 run; the salon filter is embedded, not an all-salons id list.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_name: string, fn: () => Promise<unknown>) => Response.json(await fn()),
}));

let readError: { message: string } | null = null;
let eqCalls: unknown[][] = [];
vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: () => {
      const b = makeQueryBuilder({ data: readError ? null : [{ id: "b1", salon_id: "s1" }], error: readError });
      const eq = b.eq;
      b.eq = vi.fn((...a: unknown[]) => { eqCalls.push(a); return eq(...a); });
      b.update = vi.fn(() => makeQueryBuilder({ data: { id: "b1" }, error: null }));
      return b;
    },
  }),
}));

import { GET } from "@/app/api/cron/auto-complete/route";
const run = async () =>
  (await GET(new NextRequest("http://localhost/api/cron/auto-complete", { headers: { authorization: "Bearer secret" } }))).json();

beforeEach(() => { readError = null; eqCalls = []; });

describe("auto-complete", () => {
  it("control: completes a due booking, filtering salons via the embedded column", async () => {
    const body = await run();
    expect(body.completed).toBe(1);
    expect(body.errors).toEqual([]);
    expect(eqCalls).toContainEqual(["salons.auto_complete_enabled", true]);
  });

  it("read error: reported in errors, nothing completed", async () => {
    readError = { message: "read boom" };
    const body = await run();
    expect(body.completed).toBe(0);
    expect(body.errors.join(" ")).toContain("read boom");
  });
});
