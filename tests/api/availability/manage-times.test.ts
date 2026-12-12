// POST /api/availability/manage: slot times must be real ISO datetimes with ends_at after starts_at.
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const inserted: unknown[] = [];
function builder(table: string) {
  const b: any = {
    select: () => b,
    eq: () => b,
    in: () => b,
    single: () => Promise.resolve({ data: { owner_id: "u1" }, error: null }),
    insert: (rows: unknown[]) => (inserted.push(...rows), b),
    then: (res: (v: unknown) => unknown) =>
      Promise.resolve(table === "availability_slots" ? { data: inserted, error: null } : { data: [], error: null }).then(res),
  };
  return b;
}
vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (t: string) => builder(t),
  }),
}));
vi.mock("@/lib/ratelimit", () => ({ generalLimiter: {}, applyRateLimit: vi.fn(async () => null) }));

import { POST } from "@/app/api/availability/manage/route";

const SALON = "11111111-1111-4111-8111-111111111111";
const SERVICE = "22222222-2222-4222-8222-222222222222";
const post = (starts_at: string, ends_at: string) =>
  POST(new NextRequest("http://x/api/availability/manage", {
    method: "POST",
    body: JSON.stringify({ salon_id: SALON, date: "2026-12-01", slots: [{ starts_at, ends_at, service_id: SERVICE }] }),
  }));

describe("POST /api/availability/manage slot times", () => {
  it.each([
    ["2026-12-01T09:00:00Z", "2026-12-01T09:30:00Z"],
    ["2026-12-01T10:00:00+01:00", "2026-12-01T10:30:00+01:00"],
  ])("accepts %s → %s", async (s, e) => {
    inserted.length = 0;
    const res = await post(s, e);
    expect(res.status).toBe(201);
    expect(inserted).toHaveLength(1);
  });

  it.each([
    ["garbage", "2026-12-01T09:30:00Z"],
    ["2026-12-01T09:00:00Z", "tomorrow"],
    ["2026-12-01T09:30:00Z", "2026-12-01T09:30:00Z"], // zero length
    ["2026-12-01T10:00:00Z", "2026-12-01T09:00:00Z"], // ends before start
  ])("rejects %s → %s with 400 before inserting", async (s, e) => {
    inserted.length = 0;
    const res = await post(s, e);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("VALIDATION_ERROR");
    expect(inserted).toHaveLength(0);
  });
});
