// POST /api/slots/bulk { block_date }: the blocked day is [Zurich midnight, next Zurich midnight), DST-correct.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const SALON = "11111111-1111-4111-8111-111111111111";
const USER = "33333333-3333-4333-8333-333333333333";
let bounds: { gte?: string; lt?: string; updates: number };

function slotsBuilder() {
  const b: any = {
    update: () => ((bounds.updates++), b),
    eq: () => b,
    gte: (_c: string, v: string) => ((bounds.gte = v), b),
    lt: (_c: string, v: string) => ((bounds.lt = v), b),
    select: () => Promise.resolve({ data: [{ id: "x" }], error: null }),
  };
  return b;
}
function salonsBuilder() {
  const b: any = { select: () => b, eq: () => b, single: () => Promise.resolve({ data: { owner_id: USER }, error: null }) };
  return b;
}
vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: vi.fn(async () => null), generalLimiter: {} }));
vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: USER } } }) },
    from: (t: string) => (t === "salons" ? salonsBuilder() : slotsBuilder()),
  }),
}));

import { POST } from "@/app/api/slots/bulk/route";

const post = (block_date: string) =>
  POST(new NextRequest("http://x/api/slots/bulk", { method: "POST", body: JSON.stringify({ salon_id: SALON, block_date }) }));

describe("POST /api/slots/bulk block_date Zurich bounds", () => {
  beforeEach(() => { bounds = { updates: 0 }; });

  it.each([
    ["2026-12-01", "2026-11-30T23:00:00.000Z", "2026-12-01T23:00:00.000Z"], // winter, UTC+1
    ["2026-07-01", "2026-06-30T22:00:00.000Z", "2026-07-01T22:00:00.000Z"], // summer, UTC+2
    ["2026-03-29", "2026-03-28T23:00:00.000Z", "2026-03-29T22:00:00.000Z"], // spring-forward: 23h day
    ["2026-10-25", "2026-10-24T22:00:00.000Z", "2026-10-25T23:00:00.000Z"], // fall-back: 25h day
  ])("%s blocks [%s, %s)", async (d, gte, lt) => {
    const res = await post(d);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ blocked: 1 });
    expect(bounds).toEqual({ gte, lt, updates: 1 });
  });

  it("rejects an impossible calendar date with 400 and never updates", async () => {
    expect((await post("2026-02-30")).status).toBe(400);
    expect(bounds.updates).toBe(0);
  });
});
