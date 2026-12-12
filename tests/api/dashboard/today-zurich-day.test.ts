// GET /api/dashboard/today: "today" is the Zurich civil day even when the runtime runs in UTC.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

process.env.TZ = "UTC"; // production runtime zone; setHours-based bounds pass only under Europe/Zurich

const h = vi.hoisted(() => ({ bounds: {} as Record<string, string> }));
vi.mock("@/lib/active-salon", () => ({ getActiveSalon: async () => ({ id: "salon1", average_rating: 4.5 }) }));
vi.mock("@/lib/auth/require", () => ({ requireSalonAccess: async () => ({ via: "owner" }) }));
vi.mock("@/lib/supabase", () => {
  const b: any = new Proxy({}, {
    get: (_t, prop) => {
      if (prop === "then") return (res: (v: unknown) => unknown) => Promise.resolve({ data: [], count: 0, error: null }).then(res);
      if (prop === "gte" || prop === "lt" || prop === "lte") return (_c: string, v: string) => ((h.bounds[prop] = v), b);
      return () => b;
    },
  });
  const client = { auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) }, from: () => b, rpc: async () => ({ data: 0, error: null }) };
  return { createServerSupabaseClient: async () => client, createAdminSupabaseClient: () => client };
});

import { GET } from "@/app/api/dashboard/today/route";

describe("dashboard today Zurich day", () => {
  beforeEach(() => { h.bounds = {}; vi.useFakeTimers({ toFake: ["Date"] }); });
  afterEach(() => vi.useRealTimers());

  it.each([
    ["2026-11-30T23:30:00Z", "2026-11-30T23:00:00.000Z", "2026-12-01T23:00:00.000Z"], // 00:30 Zurich on 1 Dec
    ["2026-07-15T22:30:00Z", "2026-07-15T22:00:00.000Z", "2026-07-16T22:00:00.000Z"], // 00:30 Zurich on 16 Jul
    ["2026-10-25T12:00:00Z", "2026-10-24T22:00:00.000Z", "2026-10-25T23:00:00.000Z"], // 25h fall-back day
  ])("at %s reads [%s, %s)", async (now, gte, lt) => {
    vi.setSystemTime(new Date(now));
    expect((await GET(new NextRequest("http://x/api/dashboard/today"))).status).toBe(200);
    expect(h.bounds).toEqual({ gte, lt });
  });
});
