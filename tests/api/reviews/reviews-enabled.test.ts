// salons.reviews_enabled = false blocks NEW reviews on both write paths (booked/open and walk-in).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const SALON = "11111111-1111-4111-8111-111111111111";
const state = vi.hoisted(() => ({ writes: [] as string[], salon: {} as Record<string, unknown> }));

function client() {
  return {
    from(table: string) {
      const filters: Record<string, unknown> = {};
      let write = false;
      const rows = () => (table === "salons" ? [state.salon] : []).filter((r: any) => Object.entries(filters).every(([k, v]) => r[k] === v));
      const q: any = {
        select: () => q,
        insert: () => { write = true; state.writes.push(table); return q; },
        upsert: () => { write = true; state.writes.push(table); return q; },
        update: () => q,
        eq: (k: string, v: unknown) => { filters[k] = v; return q; },
        is: () => q, limit: () => q,
        single: async () => ({ data: write ? { id: "review-1" } : rows()[0] ?? null, error: null }),
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        then: (res: any, rej: any) => Promise.resolve({ data: rows(), error: null }).then(res, rej),
      };
      return q;
    },
  };
}

vi.mock("@/lib/supabase", () => ({ createAdminSupabaseClient: () => client() }));
vi.mock("@/lib/auth/request-user", () => ({ resolveRequestUser: async () => ({ user: { id: "user-1" }, supabase: client() }) }));
vi.mock("@/lib/feature-flags", () => ({ checkFeatureEnabled: async () => null, checkUserBanned: async () => null }));
vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: async () => null, generalLimiter: {}, bearerVerifyLimiter: {}, getClientIp: () => "ip" }));
vi.mock("@/lib/automod", () => ({ checkReview: async () => ({ flagged: false, hidden: false, reason: null }) }));
vi.mock("@/lib/posthog-server", () => ({ trackServerEvent: async () => {} }));
vi.mock("@/lib/env", () => ({ getAppUrl: () => "http://localhost", getServerEnv: () => ({ CRON_SECRET: "" }) }));
vi.mock("@/lib/walkin/authz", () => ({
  findQueueEntryByToken: async () => ({ id: "q1", salon_id: SALON, status: "completed", assigned_barber_id: null, preferred_barber_id: null, customer_id: null }),
}));

import { POST as postReview } from "@/app/api/reviews/route";
import { POST as postWalkin } from "@/app/api/walkin/review/route";

const req = (url: string, body: Record<string, unknown>) => new NextRequest(url, { method: "POST", body: JSON.stringify(body) });
const review = () => postReview(req("http://localhost/api/reviews", { salon_id: SALON, rating: 5 }));
const walkin = () => postWalkin(req("http://localhost/api/walkin/review", { token: "t".repeat(32), rating: 5 }));

beforeEach(() => { state.writes = []; vi.stubGlobal("fetch", vi.fn(async () => new Response(null))); });

describe("salons.reviews_enabled", () => {
  it.each([["/api/reviews", review], ["/api/walkin/review", walkin]])("%s: false refuses with 403 and writes no review", async (_p, call) => {
    state.salon = { id: SALON, reviews_enabled: false };
    const res = await call();
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("REVIEWS_DISABLED");
    expect(state.writes).not.toContain("reviews");
  });

  it.each([["/api/reviews", review], ["/api/walkin/review", walkin]])("%s: true still saves the review", async (_p, call) => {
    state.salon = { id: SALON, reviews_enabled: true };
    const res = await call();
    expect(res.status).toBeLessThan(300);
    expect(state.writes).toContain("reviews");
  });
});
