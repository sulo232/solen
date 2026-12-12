// discovery-deadcheck: bounded batch, stops at the time budget, still hides a dead (HTTP 400) TikTok.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_n: string, fn: () => Promise<unknown>) => Response.json(await fn()),
}));

let items: { id: string; style_name: string; tiktok_url: string }[] = [];
const limit = vi.fn();
const updates: { patch: unknown; id: string }[] = [];
vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: () => {
      let patch: unknown = null;
      const b: any = {
        select: () => b, eq: (_c: string, v: string) => { if (patch) updates.push({ patch, id: v }); return b; }, not: () => b, order: () => b,
        limit: (n: number) => { limit(n); items = items.slice(0, n); return b; },
        update: (p: unknown) => { patch = p; return b; },
        then: (res: any, rej: any) => Promise.resolve(patch ? { error: null } : { data: items, error: null }).then(res, rej),
      };
      return b;
    },
  }),
}));

import { GET } from "@/app/api/cron/discovery-deadcheck/route";

const run = async () =>
  (await (await GET(new NextRequest("http://localhost/api/cron/discovery-deadcheck", { headers: { authorization: "Bearer secret" } }))).json()) as {
    checked: number; hidden: number; dead: { id: string }[]; errors: string[];
  };
const mkItems = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `i${i}`, style_name: "s", tiktok_url: `https://tiktok.com/v/${i}` }));

describe("discovery-deadcheck", () => {
  beforeEach(() => { limit.mockClear(); updates.length = 0; });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("selects a bounded batch", async () => {
    items = mkItems(500);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const r = await run();
    expect(limit).toHaveBeenCalledWith(expect.any(Number));
    expect(limit.mock.calls[0][0]).toBeLessThanOrEqual(100);
    expect(r.checked).toBeLessThanOrEqual(100);
  });

  it("stops at the time budget", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    items = mkItems(10);
    vi.stubGlobal("fetch", vi.fn(async () => { vi.setSystemTime(Date.now() + 10_000); return new Response("{}", { status: 200 }); }));
    const r = await run();
    expect(r.checked).toBe(2);
    expect(r.errors.join()).toContain("time budget reached");
  });

  it("still detects and hides a dead item", async () => {
    items = mkItems(3);
    vi.stubGlobal("fetch", vi.fn(async (u: string) => new Response("{}", { status: u.includes("%2F1") ? 400 : 200 })));
    const r = await run();
    expect(r).toMatchObject({ checked: 3, hidden: 1 });
    expect(r.dead.map((d) => d.id)).toEqual(["i1"]);
    expect(updates).toEqual([{ patch: { is_active: false }, id: "i1" }]);
  });
});
