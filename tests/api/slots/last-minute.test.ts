import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({ rate: vi.fn(), ip: vi.fn(), client: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: mocks.rate, getClientIp: mocks.ip, generalLimiter: "general" }));
vi.mock("@/lib/supabase", () => ({ createServerSupabaseClient: mocks.client }));
import { GET } from "@/app/api/slots/last-minute/route";

type Salon = { id: string; is_active: boolean; listed_on_marketplace: boolean; is_test: boolean; last_minute_discount_percent: number };
type Slot = { id: string; salon_id: string; starts_at: string; status: string; price_override: number | null; service: { price: number } };
let salons: Salon[];
let slots: Slot[];
let failTable: string | null;
let calls: { table: string; method: string; args: unknown[] }[];
const visible = (id: string, discount = 20): Salon => ({ id, is_active: true, listed_on_marketplace: true, is_test: false, last_minute_discount_percent: discount });
const slot = (id: string, salon_id: string): Slot => ({ id, salon_id, starts_at: "2099-01-01T09:00:00.000Z", status: "available", price_override: null, service: { price: 100 } });

function query(table: string) {
  let rows: any[] = table === "salons" ? [...salons] : slots.map((s) => ({ ...s, salon: salons.find((v) => v.id === s.salon_id) }));
  let start = 0, end = Infinity;
  const record = (method: string, ...args: unknown[]) => calls.push({ table, method, args });
  const field = (row: any, key: string) => key.split(".").reduce((value, part) => value?.[part], row);
  const builder: any = {
    select: (...args: unknown[]) => { record("select", ...args); return builder; },
    eq: (key: string, value: unknown) => { record("eq", key, value); rows = rows.filter((r) => field(r, key) === value); return builder; },
    gt: (key: string, value: any) => { record("gt", key, value); rows = rows.filter((r) => field(r, key) > value); return builder; },
    in: (key: string, values: unknown[]) => { record("in", key, values); rows = rows.filter((r) => values.includes(field(r, key))); return builder; },
    order: (key: string, options: unknown) => { record("order", key, options); rows.sort((a, b) => String(field(a, key)).localeCompare(String(field(b, key)))); return builder; },
    limit: (n: number) => { record("limit", n); end = Math.min(end, n - 1); return builder; },
    range: (a: number, b: number) => { record("range", a, b); start = a; end = b; return builder; },
    then: (resolve: (value: unknown) => void) => resolve(failTable === table ? { data: null, error: { message: "fixture failure" }, count: null } : { data: rows.slice(start, end + 1), error: null, count: rows.length }),
  };
  return builder;
}
const request = (q = "") => new NextRequest(`http://localhost/api/slots/last-minute${q}`);
beforeEach(() => {
  vi.clearAllMocks(); calls = []; failTable = null;
  salons = [visible("a")]; slots = [slot("one", "a")];
  mocks.rate.mockResolvedValue(null); mocks.ip.mockReturnValue("203.0.113.1");
  mocks.from.mockImplementation(query); mocks.client.mockResolvedValue({ from: mocks.from });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("last-minute slots", () => {
  it("returns only eligible salons, preserves filters and deterministic ordering before pagination", async () => {
    salons = [visible("a"), visible("zero", 0), { ...visible("hidden"), is_active: false }, { ...visible("test"), is_test: true }, { ...visible("unlisted"), listed_on_marketplace: false }];
    slots = [slot("two", "a"), slot("one", "a"), ...salons.slice(1).map((s) => slot(s.id, s.id))];
    const response = await GET(request("?limit=1&offset=1"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ total: 2, items: [{ id: "two", original_price: 100, discounted_price: 80 }] });
    expect(mocks.rate).toHaveBeenCalledWith("general", { ip: "203.0.113.1" });
    expect(calls).toContainEqual({ table: "availability_slots", method: "in", args: ["salon_id", ["a"]] });
    expect(calls.filter((c) => c.table === "availability_slots" && c.method === "eq").map((c) => c.args)).toEqual(expect.arrayContaining([["status", "available"], ["salon.is_active", true], ["salon.listed_on_marketplace", true], ["salon.is_test", false]]));
    expect(calls).toContainEqual({ table: "availability_slots", method: "gt", args: ["salon.last_minute_discount_percent", 0] });
    expect(calls.filter((c) => c.table === "availability_slots" && c.method === "order").map((c) => c.args[0])).toEqual(["starts_at", "id"]);
    expect(calls.findIndex((c) => c.method === "in")).toBeLessThan(calls.findIndex((c) => c.table === "availability_slots" && c.method === "range"));
  });
  it("returns empty without a slot query when no salon qualifies", async () => {
    salons = [visible("a", 0)];
    expect(await (await GET(request())).json()).toEqual({ items: [], total: 0 });
    expect(mocks.from).not.toHaveBeenCalledWith("availability_slots");
  });
  it("continues through short eligible pages instead of truncating at a server cap", async () => {
    salons = [visible("a"), visible("b"), visible("c")]; slots = [slot("one", "c")];
    const original = mocks.from.getMockImplementation()!;
    mocks.from.mockImplementation((table: string) => { const q = original(table); if (table === "salons") { const limit = q.limit; q.limit = (n: number) => limit(Math.min(n, 1)); } return q; });
    expect((await (await GET(request())).json()).total).toBe(1);
    expect(calls).toContainEqual({ table: "availability_slots", method: "in", args: ["salon_id", ["a", "b", "c"]] });
  });
  it.each(["salons", "availability_slots"])("fails closed when %s query fails", async (table) => {
    failTable = table; expect((await GET(request())).status).toBe(500);
    if (table === "salons") expect(mocks.from).not.toHaveBeenCalledWith("availability_slots");
  });
  it.each(["?limit=0", "?limit=51", "?limit=1.5", "?limit=", "?offset=-1", "?offset=NaN", "?offset=9007199254740991&limit=2"])("rejects invalid pagination %s before querying", async (q) => {
    expect((await GET(request(q))).status).toBe(400); expect(mocks.client).not.toHaveBeenCalled();
  });
  it("returns the limiter response without querying", async () => {
    mocks.rate.mockResolvedValue(NextResponse.json({ error: "rate limited" }, { status: 429 }));
    expect((await GET(request())).status).toBe(429); expect(mocks.client).not.toHaveBeenCalled();
  });
});
