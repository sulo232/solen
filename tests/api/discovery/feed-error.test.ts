import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/feature-flags", () => ({
  checkFeatureEnabled: vi.fn(async () => {
    throw new Error("secret db detail: relation foo does not exist");
  }),
}));
vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: vi.fn(), discoveryFeedLimiter: {}, getClientIp: () => "1.2.3.4" }));
vi.mock("@/lib/supabase", () => ({ createServerSupabaseClient: vi.fn(), createAdminSupabaseClient: vi.fn() }));

import { GET } from "@/app/api/discovery/feed/route";

describe("GET /api/discovery/feed unhandled error", () => {
  it("returns a generic message, not the exception text", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await GET(new Request("http://x/api/discovery/feed") as any);
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(body.error).toBe("internal error");
    expect(JSON.stringify(body)).not.toContain("secret");
    expect(body.items).toEqual([]);
  });
});
