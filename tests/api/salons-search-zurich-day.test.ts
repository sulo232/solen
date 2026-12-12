// GET /api/salons ?date=: availability filters read the Zurich civil day, not the UTC day.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ rpc: [] as { name: string; args: Record<string, unknown> }[] }));
function builder(table: string) {
  const rows = table === "salons" ? [{ id: "s1", name: "Fixture", slug: "fixture", is_active: true }] : [];
  const b: any = new Proxy(
    {},
    {
      get: (_t, prop) =>
        prop === "then"
          ? (res: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null, count: rows.length }).then(res)
          : prop === "single" || prop === "maybeSingle"
            ? () => Promise.resolve({ data: null, error: null })
            : () => b,
    },
  );
  return b;
}
const client = {
  auth: { getUser: async () => ({ data: { user: null } }) },
  from: (t: string) => builder(t),
  rpc: (name: string, args: Record<string, unknown>) => {
    h.rpc.push({ name, args });
    return Promise.resolve({ data: name === "salons_with_slot_in_hours" ? [{ salon_id: "other" }] : [], error: null });
  },
};
vi.mock("@/lib/supabase", () => ({ createServerSupabaseClient: async () => client, createAdminSupabaseClient: () => client }));
vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: async () => null, generalLimiter: {}, authLimiter: {}, getClientIp: () => "ip" }));
vi.mock("@/lib/feature-flags", () => ({ checkFeatureEnabled: async () => null, checkUserBanned: async () => null }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/ai/translate", () => ({ autoTranslateDescription: vi.fn() }));
vi.mock("@/lib/search/embeddings", () => ({ generateEmbedding: vi.fn() }));

import { GET } from "@/app/api/salons/route";

const get = (qs: string) => GET(new NextRequest(`http://x/api/salons?${qs}`));
const calls = (name: string) => h.rpc.filter((c) => c.name === name).map((c) => c.args);

describe("GET /api/salons Zurich day", () => {
  beforeEach(() => { h.rpc = []; });

  it("date narrow and next-available use [Zurich midnight, next Zurich midnight)", async () => {
    // 2026-07-01 is UTC+2.
    expect((await get("date=2026-07-01")).status).toBe(200);
    for (const a of calls("salons_with_slot_in_hours")) {
      expect(a).toMatchObject({ p_from: "2026-06-30T22:00:00.000Z", p_to: "2026-07-01T21:59:59.999Z" });
    }
    expect(calls("salons_with_slot_in_hours").length).toBeGreaterThan(0);
    expect(calls("next_available_dates")).toEqual([{ p_salon_ids: ["s1"], p_after: "2026-07-01T21:59:59.999Z" }]);
  });

  it("period filter on a fall-back day spans the 25h Zurich day", async () => {
    await get("date=2026-10-25&period=morning");
    expect(calls("salons_with_slot_in_hours")[0]).toMatchObject({ p_from: "2026-10-24T22:00:00.000Z", p_to: "2026-10-25T22:59:59.999Z" });
  });

  it("an impossible calendar date matches nothing and is never sent to the RPCs", async () => {
    const res = await get("date=2026-02-30");
    expect((await res.json()).items).toEqual([]);
    expect(calls("next_available_dates")).toEqual([]);
    for (const a of calls("salons_with_slot_in_hours")) expect(String(a.p_from)).not.toContain("2026-02-30");
  });
});
