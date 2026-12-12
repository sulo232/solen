// GET /api/dashboard/today: up-next and now time labels print Zurich wall-clock, not the UTC runtime's clock.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

process.env.TZ = "UTC"; // production runtime zone

const h = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }));
vi.mock("@/lib/active-salon", () => ({ getActiveSalon: async () => ({ id: "salon1", average_rating: 4.5 }) }));
vi.mock("@/lib/auth/require", () => ({ requireSalonAccess: async () => ({ via: "owner" }) }));
vi.mock("@/lib/supabase", () => {
  const b: any = new Proxy({}, {
    get: (_t, prop) =>
      prop === "then"
        ? (res: (v: unknown) => unknown) => Promise.resolve({ data: h.rows, count: 0, error: null }).then(res)
        : () => b,
  });
  const client = { auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) }, from: () => b, rpc: async () => ({ data: 0, error: null }) };
  return { createServerSupabaseClient: async () => client, createAdminSupabaseClient: () => client };
});

import { GET } from "@/app/api/dashboard/today/route";

const booking = (id: string, starts_at: string) => ({ id, starts_at, total_price: 50, status: "confirmed", services: { name_de: "Schnitt" }, profiles: { display_name: "Kundin" } });

describe("dashboard today time labels", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-07-16T08:10:00Z")); }); // 10:10 Zurich
  afterEach(() => vi.useRealTimers());

  it("prints the Zurich time for the current and next booking", async () => {
    h.rows = [booking("now", "2026-07-16T08:00:00Z"), booking("next", "2026-07-16T12:30:00Z")];
    const json = await (await GET(new NextRequest("http://x/api/dashboard/today"))).json();
    expect(json.now.time).toBe("10:00");
    expect(json.up_next.map((u: { time: string }) => u.time)).toEqual(["14:30"]);
  });
});
