// search/event: the session cookie is only set when the caller reports consent_given === true.
import { describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: vi.fn(() => Promise.resolve(null)), generalLimiter: {}, getClientIp: () => "192.0.2.1" }));
vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: () =>
    Promise.resolve({ auth: { getUser: () => Promise.resolve({ data: { user: null } }) } }),
  createAdminSupabaseClient: () => ({ from: () => makeQueryBuilder({ data: null, error: null }) }),
}));

import { POST } from "@/app/api/search/event/route";

const post = (consent_given: unknown) =>
  POST(new NextRequest("http://localhost/api/search/event", {
    method: "POST",
    body: JSON.stringify({ kind: "impression", query: "haircut", locale: "de", results_count: 3, consent_given }),
  }));

describe("search/event session cookie", () => {
  it("sets no cookie without consent", async () => {
    for (const c of [false, undefined, "true"]) {
      const res = await post(c);
      expect(res.status).toBe(204);
      expect(res.headers.get("set-cookie")).toBeNull();
    }
  });
  it("still sets the httpOnly cookie with consent", async () => {
    const res = await post(true);
    expect(res.status).toBe(204);
    expect(res.headers.get("set-cookie")).toMatch(/HttpOnly/i);
  });
});
