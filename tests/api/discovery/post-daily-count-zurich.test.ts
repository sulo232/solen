// POST /api/discovery/post: the daily post count behind auto-flagging starts at Zurich midnight.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ since: "" }));
vi.mock("@/lib/feature-flags", () => ({ checkFeatureEnabled: async () => null, checkUserBanned: async () => null }));
vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: async () => null, discoveryPostLimiter: {} }));
vi.mock("@/lib/supabase", () => {
  const q: any = new Proxy({}, {
    get: (_t, prop) => {
      if (prop === "gte") return (_c: string, v: string) => ((h.since = v), q);
      if (prop === "single" || prop === "maybeSingle") return async () => ({ data: { id: "item1", status: "published", role: "customer" }, error: null });
      if (prop === "then") return (res: (v: unknown) => unknown) => Promise.resolve({ count: 0, error: null }).then(res);
      return () => q;
    },
  });
  return { createServerSupabaseClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from: () => q }) };
});

import { POST } from "@/app/api/discovery/post/route";

describe("discovery post daily count", () => {
  beforeEach(() => { h.since = ""; vi.useFakeTimers({ toFake: ["Date"] }); });
  afterEach(() => vi.useRealTimers());

  it("00:30 Zurich counts from that Zurich midnight, not the previous UTC midnight", async () => {
    vi.setSystemTime(new Date("2026-07-15T22:30:00Z")); // 00:30 Zurich, 16 Jul
    const res = await POST(new NextRequest("http://x/api/discovery/post", {
      method: "POST",
      body: JSON.stringify({ category: "hair", gender: "female", media_type: "photo", tos_accepted: true }),
    }));
    expect(res.status).toBe(200);
    expect(h.since).toBe("2026-07-15T22:00:00.000Z");
  });
});
