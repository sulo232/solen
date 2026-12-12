// cron/generate-slots capacity passes (nail stations, barber chairs): a failed read, revert or
// block write is a red run, and a failed revert stops that salon before any re-blocking.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { makeQueryBuilder } from "../../helpers/supabase-stub";

vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ CRON_SECRET: "secret" }) }));
vi.mock("@/lib/cron-auth", () => ({ verifyCronSecret: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/cron-run", () => ({
  withCronRun: async (_name: string, fn: () => Promise<unknown>) => Response.json(await fn()),
}));

type R = { data: unknown; error: { message: string } | null };
const ok = (data: unknown): R => ({ data, error: null });
const fail: R = { data: null, error: { message: "boom" } };
const at = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
// Two overlapping future slots against a capacity of 1 (lib/slots/overlap blocks both, its existing rule).
const SLOTS = [
  { id: "a", starts_at: at(24), ends_at: at(25) },
  { id: "b", starts_at: at(24), ends_at: at(25) },
];
let reads: Record<string, R> = {};
let writes: Record<string, R> = {};
const blockCalls: unknown[] = [];

vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({
    rpc: () => Promise.resolve(ok([])),
    from: (t: string) => {
      const b = makeQueryBuilder(reads[t] ?? ok([]));
      b.update = vi.fn((v: { status: string }) => {
        if (v.status === "blocked") blockCalls.push(v);
        return makeQueryBuilder(writes[`${t}:${v.status}`] ?? ok(null));
      });
      return b;
    },
  }),
}));

import { GET } from "@/app/api/cron/generate-slots/route";

async function run() {
  const res = await GET(new NextRequest("http://localhost/api/cron/generate-slots", { headers: { authorization: "Bearer secret" } }));
  return (await res.json()) as { errors?: string[]; stages: { nailCapacity: { slotsBlocked: number } } };
}

beforeEach(() => {
  blockCalls.length = 0;
  writes = {};
  reads = {
    salons: ok([{ id: "s1", categories: ["nails"] }]),
    staff_members: ok([]), // no staff: slot generation does nothing, only the capacity pass runs
    nail_stations: ok({ station_count: 1, sterilization_buffer_minutes: 0 }),
    barber_chairs: ok({ chair_count: 1, buffer_minutes: 0 }),
    availability_slots: ok(SLOTS),
  };
});

describe("generate-slots capacity pass errors", () => {
  it("control: blocks the over-capacity slots with no errors", async () => {
    const out = await run();
    expect(out.errors).toBeUndefined();
    expect(out.stages.nailCapacity.slotsBlocked).toBe(2);
    expect(blockCalls).toHaveLength(2);
  });

  it("a salon with no station config is skipped, not an error", async () => {
    reads.nail_stations = ok(null);
    const out = await run();
    expect(out.errors).toBeUndefined();
    expect(blockCalls).toHaveLength(0);
  });

  it.each([
    ["config read", () => { reads.nail_stations = fail; }, "nail_stations read failed: boom"],
    ["revert", () => { writes["availability_slots:available"] = fail; }, "capacity-block revert failed: boom"],
    ["slot read", () => { reads.availability_slots = fail; }, "slot read failed: boom"],
  ])("a failed %s is a red run and blocks nothing", async (_n, arrange, msg) => {
    arrange();
    const out = await run();
    expect(out.errors).toEqual([`nail station limiting failed for salon s1: ${msg}`]);
    expect(blockCalls).toHaveLength(0);
  });

  it("a failed block write is reported per slot", async () => {
    writes["availability_slots:blocked"] = fail;
    const out = await run();
    expect(out.errors).toEqual(["nail capacity block failed for salon s1 slot a: boom", "nail capacity block failed for salon s1 slot b: boom"]);
  });

  it("the barber chair pass reports the same way", async () => {
    reads.salons = ok([{ id: "s2", categories: ["barbershop"] }]);
    reads.barber_chairs = fail;
    const out = await run();
    expect(out.errors).toEqual(["barber chair limiting failed for salon s2: barber_chairs read failed: boom"]);
  });
});
