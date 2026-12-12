// PATCH /api/profile: a failed notification_preferences (consent) write must surface as 500, not 200.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

let upsertError: { message: string } | null = null;
vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: vi.fn(() => Promise.resolve(null)), generalLimiter: {} }));
vi.mock("@/lib/active-salon", () => ({ getActiveSalon: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({}),
  createServerSupabaseClient: () =>
    Promise.resolve({
      auth: { getUser: () => Promise.resolve({ data: { user: { id: "u1" } } }) },
      from: (table: string) => {
        if (table === "notification_preferences") return { upsert: () => Promise.resolve({ error: upsertError }) };
        throw new Error(`unexpected table ${table}`);
      },
    }),
}));

import { PATCH } from "@/app/api/profile/route";

const patch = () =>
  PATCH(new NextRequest("http://localhost/api/profile", { method: "PATCH", body: JSON.stringify({ deals_enabled: false }) }));

describe("PATCH /api/profile consent save", () => {
  beforeEach(() => { upsertError = null; });
  it("returns 500 when the preferences upsert fails", async () => {
    upsertError = { message: "boom" };
    expect((await patch()).status).toBe(500);
  });
  it("returns 200 when the upsert succeeds", async () => {
    expect((await patch()).status).toBe(200);
  });
});
