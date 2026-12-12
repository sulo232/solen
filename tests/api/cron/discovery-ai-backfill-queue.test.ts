// discovery-ai-backfill: stops at the time budget, and looks that keep failing are requeued behind the rest
// (updated_at bump + ordering) instead of starving valid looks at the head of the queue.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret", GEMINI_API_KEY: "k" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_n: string, fn: () => Promise<unknown>) => Response.json(await fn()),
}));
const analyzeImage = vi.fn();
vi.mock("@/lib/ai-vision", () => ({
  analyzeDiscoveryImage: (...a: unknown[]) => analyzeImage(...a),
  analyzeDiscoveryTikTok: vi.fn(),
}));

type Row = { id: string; created_at: string; updated_at: string; image_url: string | null; description_en: string | null };
let rows: Row[] = [];
let tick = 0;

// Tiny in-memory discovery_items: honours order(updated_at, created_at), limit, and update().in()/eq().
vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    from: () => {
      let orderCols: string[] = [];
      let max = Infinity;
      let patch: Partial<Row> | null = null;
      let ids: string[] | null = null;
      const b: any = {
        select: () => b, is: () => b, eq: (_c: string, v: string) => { ids = [v]; return b; },
        in: (_c: string, v: string[]) => { ids = v; return b; },
        order: (c: string) => { orderCols.push(c); return b; },
        limit: (n: number) => { max = n; return b; },
        update: (p: Partial<Row>) => { patch = p; return b; },
        then: (res: any, rej: any) => {
          if (patch) {
            for (const r of rows) if (ids?.includes(r.id)) Object.assign(r, patch);
            return Promise.resolve({ error: null }).then(res, rej);
          }
          const data = rows
            .filter((r) => r.description_en === null)
            .sort((a, z) => { for (const c of orderCols) { const d = String((a as any)[c]).localeCompare(String((z as any)[c])); if (d) return d; } return 0; })
            .slice(0, max)
            .map((r) => ({ ...r, category: "hair", tiktok_url: null, tiktok_thumbnail_url: null, media_type: "image" }));
          return Promise.resolve({ data, error: null }).then(res, rej);
        },
      };
      return b;
    },
  }),
}));

import { GET } from "@/app/api/cron/discovery-ai-backfill/route";

const ai = { description_en: "d", description_de: "d", description_fr: "d", description_it: "d", style_name: "s" };
const run = async () =>
  (await (await GET(new NextRequest("http://localhost/api/cron/discovery-ai-backfill", { headers: { authorization: "Bearer secret" } }))).json()) as {
    analyzed: number; failed: number; processed: number; errors: string[];
  };
const mk = (id: string, image: string | null): Row => {
  const t = `2026-01-01T00:00:${String(tick++).padStart(2, "0")}Z`;
  return { id, created_at: t, updated_at: t, image_url: image, description_en: null };
};

describe("discovery-ai-backfill queue", () => {
  beforeEach(() => { tick = 0; analyzeImage.mockReset(); });
  afterEach(() => vi.useRealTimers());

  it("stops at the time budget and reports how many it processed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    rows = Array.from({ length: 10 }, (_, i) => mk(`i${i}`, "https://x/img.jpg"));
    analyzeImage.mockImplementation(async () => { vi.setSystemTime(Date.now() + 10_000); return ai; }); // ~10s per look
    const r = await run();
    expect(r.processed).toBe(2);
    expect(rows.filter((x) => x.description_en).length).toBe(2);
    expect(r.errors.join()).toContain("time budget reached");
  });

  it("ten permanently failing looks do not starve a valid look", async () => {
    rows = [...Array.from({ length: 10 }, (_, i) => mk(`bad${i}`, null)), mk("good", "https://x/img.jpg")];
    analyzeImage.mockResolvedValue(ai);
    const first = await run();
    expect(first.failed).toBe(10);
    const second = await run();
    expect(second.analyzed).toBe(1);
    expect(rows.find((x) => x.id === "good")?.description_en).toBe("d");
  });

  it("describes a normal item", async () => {
    rows = [mk("ok", "https://x/img.jpg")];
    analyzeImage.mockResolvedValue(ai);
    const r = await run();
    expect(r).toMatchObject({ analyzed: 1, failed: 0, processed: 1 });
    expect(rows[0].description_en).toBe("d");
  });
});
