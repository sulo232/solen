import { describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const createServer = vi.fn();
vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: (...a: unknown[]) => createServer(...a),
  createAdminSupabaseClient: vi.fn(),
}));
vi.mock("@/lib/auth/require", () => ({ requireSalonAccess: vi.fn() }));
vi.mock("@/lib/ratelimit", () => ({
  generalLimiter: {},
  getClientIp: () => "1.2.3.4",
  applyRateLimit: vi.fn(async () => NextResponse.json({ message: "slow down" }, { status: 429 })),
}));

import { GET } from "@/app/api/slots/route";

describe("GET /api/slots public rate limit", () => {
  it("returns 429 before any DB client is created", async () => {
    const res = await GET(new NextRequest("http://x/api/slots?salon_id=s1&date=2026-12-01"));
    expect(res.status).toBe(429);
    expect(createServer).not.toHaveBeenCalled();
  });
});
