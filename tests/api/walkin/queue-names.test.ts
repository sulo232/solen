// GET /api/walkin/queue is public. Before: it returned every waiting customer's name to anyone.
// Now only the salon's own team (owner, admin, staff with the calendar area) gets names.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/feature-flags", () => ({
  checkFeatureEnabled: vi.fn(() => Promise.resolve(null)),
  checkUserBanned: vi.fn(() => Promise.resolve(null)),
}));
vi.mock("@/lib/ratelimit", () => ({
  applyRateLimit: vi.fn(() => Promise.resolve(null)),
  generalLimiter: {}, bearerVerifyLimiter: {},
  getClientIp: vi.fn(() => "127.0.0.1"),
}));
let isTeam = false;
const access = vi.fn(() => Promise.resolve(isTeam ? { via: "owner" } : NextResponse.json({}, { status: 401 })));
vi.mock("@/lib/auth/require", () => ({ requireSalonAccess: (...a: unknown[]) => access(...(a as [])) }));

const QUEUE = [
  { id: "q1", customer_name: "Anna Muster", position: 1, status: "in_chair" },
  { id: "q2", customer_name: "Beat Keller", position: 2, status: "waiting" },
];
const rows: Record<string, unknown> = {
  salons: { id: "salon-1", walkin_enabled: true },
  barber_walkin_queue: QUEUE,
  staff_members: [{ id: "s1" }],
  services: [{ duration_minutes: 30 }],
};
vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({ from: (t: string) => makeQueryBuilder({ data: rows[t] ?? null, error: null }) }),
  createServerSupabaseClient: vi.fn(),
}));

import { GET } from "@/app/api/walkin/queue/route";
const get = () => GET(new NextRequest("http://localhost/api/walkin/queue?salon_id=salon-1"));

beforeEach(() => { isTeam = false; access.mockClear(); });

describe("GET /api/walkin/queue names", () => {
  it("public caller: positions and counts, no names", async () => {
    const body = await (await get()).json();
    expect(body.queueLength).toBe(1);
    expect([...body.queue, ...body.inChair].map((q: any) => q.customer_name)).toEqual([null, null]);
    expect(body.queue[0].position).toBe(2);
  });
  it("salon team: names kept, checked against this salon's calendar area", async () => {
    isTeam = true;
    const body = await (await get()).json();
    expect(body.queue[0].customer_name).toBe("Beat Keller");
    expect(body.inChair[0].customer_name).toBe("Anna Muster");
    expect(access).toHaveBeenCalledWith("salon-1", "calendar");
  });
});
