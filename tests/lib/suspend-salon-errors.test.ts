// cancelAndRefundSalonBookings: the live-booking read used to be unbounded with its error
// dropped, so a failed read looked like "salon had no bookings" while paid bookings stayed live.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { makeQueryBuilder } from "../helpers/supabase-stub";

vi.mock("@/lib/bookings/issue-refund", () => ({
  issueRefund: vi.fn(() => Promise.resolve()),
  RefundError: class RefundError extends Error {},
}));

import { cancelAndRefundSalonBookings } from "@/lib/bookings/suspend-salon";

let live: { id: string; slot_id: null; paid_amount: number; refunded_amount: number }[] = [];
let readError: { message: string } | null = null;
let castResult: { data: unknown; error: { message: string } | null } = { data: { id: "x" }, error: null };

function readChain() {
  const chain: any = {};
  for (const m of ["select", "eq", "in", "order"]) chain[m] = () => chain;
  const result = (a: number, b: number) =>
    Promise.resolve(readError ? { data: null, error: readError } : { data: live.slice(a, b + 1), error: null });
  chain.range = (a: number, b: number) => result(a, b);
  chain.then = (ok: any, bad: any) => result(0, Infinity).then(ok, bad); // old unbounded read
  return chain;
}
const admin: any = { from: () => ({ select: () => readChain(), update: () => makeQueryBuilder(castResult) }) };

const mk = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `b${i}`, slot_id: null, paid_amount: 0, refunded_amount: 0 }));
const run = () => cancelAndRefundSalonBookings(admin, "salon1", "test", "freeze");

beforeEach(() => {
  live = [];
  readError = null;
  castResult = { data: { id: "x" }, error: null };
});

describe("cancelAndRefundSalonBookings errors", () => {
  it("control: 450 live bookings across pages, all cancelled, no errors", async () => {
    live = mk(450);
    const r = await run();
    expect(r.cancelled).toBe(450);
    expect(r.errors).toEqual([]);
  });

  it("read fails: reported in errors, not a silent empty salon", async () => {
    readError = { message: "db down" };
    const r = await run();
    expect(r.cancelled).toBe(0);
    expect(r.errors.join(" ")).toContain("db down");
  });

  it("over the page bound: stops at the bound and says to re-run", async () => {
    live = mk(2100);
    const r = await run();
    expect(r.cancelled).toBe(2000);
    expect(r.errors.join(" ")).toContain("re-run");
  });

  it("cancel write errors: reported, not counted as a race skip", async () => {
    live = mk(2);
    castResult = { data: null, error: { message: "write boom" } };
    const r = await run();
    expect(r.raceSkipped).toBe(0);
    expect(r.errors.join(" ")).toContain("write boom");
  });
});
