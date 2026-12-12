// tests/lib/bookings/auto-assign.test.ts
//
// testing-release-09: auto-assign.ts picks which stylist an "any staff"
// booking lands on and enforces the per-stylist daily cap. It mutates which
// slot gets claimed (money follows the slot via claim-slot.ts's CAS), so a
// wrong pick either over-books a capped stylist or silently ignores the
// salon's configured limit. Pure-logic level, hand-stubbed db, no network.

import { describe, it, expect, vi } from "vitest";
import { countStaffBookingsOnDay, pickSlotForAnyStaff } from "@/lib/bookings/auto-assign";

/** Chainable query-builder stub matching the calls auto-assign.ts makes
 *  (select/eq/gte/lte/in/order/limit), resolving to a scripted result. */
function makeQueryBuilder(result: { data?: unknown; count?: number; error?: unknown }) {
  const builder: any = {
    select: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    gte: vi.fn(() => builder),
    lte: vi.fn(() => builder),
    lt: vi.fn(() => builder),
    in: vi.fn(() => builder),
    order: vi.fn(() => builder),
    limit: vi.fn(() => Promise.resolve(result)),
    then: (onFulfilled: any, onRejected: any) => Promise.resolve(result).then(onFulfilled, onRejected),
  };
  return builder;
}

function makeDb(results: Array<{ data?: unknown; count?: number; error?: unknown }>) {
  let i = 0;
  const from = vi.fn(() => {
    if (i >= results.length) throw new Error(`makeDb: .from() called more times than the ${results.length} scripted results`);
    return makeQueryBuilder(results[i++]);
  });
  return { from };
}

const slot = (id: string, staffId: string | null) => ({ id, staff_member_id: staffId, starts_at: "2026-08-01T09:00:00Z" });

describe("countStaffBookingsOnDay", () => {
  it("returns the count from a head:true query", async () => {
    const db = makeDb([{ count: 3 }]);
    const result = await countStaffBookingsOnDay(db as any, "salon-1", "staff-1", "2026-08-01");
    expect(result).toBe(3);
  });

  it("returns 0 when count is null (no matching rows)", async () => {
    const db = makeDb([{ count: undefined }]);
    const result = await countStaffBookingsOnDay(db as any, "salon-1", "staff-1", "2026-08-01");
    expect(result).toBe(0);
  });
});

describe("pickSlotForAnyStaff", () => {
  it("returns null immediately for an empty candidate list", async () => {
    const db = makeDb([]);
    const result = await pickSlotForAnyStaff(db as any, [], { method: "least_busy", dailyLimitOn: false, dailyLimit: 5, salonId: "s-1", day: "2026-08-01" });
    expect(result).toBeNull();
  });

  it("returns the first candidate when no slot carries a staff_member_id (unstaffed)", async () => {
    const db = makeDb([]);
    const candidates = [slot("slot-1", null), slot("slot-2", null)];
    const result = await pickSlotForAnyStaff(db as any, candidates, { method: "least_busy", dailyLimitOn: false, dailyLimit: 5, salonId: "s-1", day: "2026-08-01" });
    expect(result).toBe(candidates[0]);
  });

  it("least_busy: picks the stylist with the fewest active bookings that day", async () => {
    const db = makeDb([
      { data: [{ staff_member_id: "busy" }, { staff_member_id: "busy" }, { staff_member_id: "quiet" }] }, // day counts: busy=2, quiet=1
    ]);
    const candidates = [slot("slot-busy", "busy"), slot("slot-quiet", "quiet")];
    const result = await pickSlotForAnyStaff(db as any, candidates, { method: "least_busy", dailyLimitOn: false, dailyLimit: 5, salonId: "s-1", day: "2026-08-01" });
    expect(result?.staff_member_id).toBe("quiet");
  });

  it("daily limit: drops a capped stylist and picks the one still under the cap", async () => {
    const db = makeDb([
      { data: [{ staff_member_id: "capped" }, { staff_member_id: "capped" }] }, // capped has 2 bookings, limit=2 -> excluded
    ]);
    const candidates = [slot("slot-capped", "capped"), slot("slot-free", "free")];
    const result = await pickSlotForAnyStaff(db as any, candidates, { method: "manual", dailyLimitOn: true, dailyLimit: 2, salonId: "s-1", day: "2026-08-01" });
    expect(result?.staff_member_id).toBe("free");
  });

  it("daily limit: returns null when EVERY candidate stylist is capped (caller must reject the booking)", async () => {
    const db = makeDb([
      { data: [{ staff_member_id: "a" }, { staff_member_id: "a" }, { staff_member_id: "b" }, { staff_member_id: "b" }] },
    ]);
    const candidates = [slot("slot-a", "a"), slot("slot-b", "b")];
    const result = await pickSlotForAnyStaff(db as any, candidates, { method: "manual", dailyLimitOn: true, dailyLimit: 2, salonId: "s-1", day: "2026-08-01" });
    expect(result).toBeNull();
  });

  it("round_robin: picks the least-recently-assigned stylist (never-booked sorts first)", async () => {
    const db = makeDb([
      { data: [] }, // day counts (no daily limit configured, still queried)
      { data: [{ staff_member_id: "recent", starts_at: "2026-07-30T10:00:00Z" }] }, // "fresh" never appears -> sorts first
    ]);
    const candidates = [slot("slot-recent", "recent"), slot("slot-fresh", "fresh")];
    const result = await pickSlotForAnyStaff(db as any, candidates, { method: "round_robin", dailyLimitOn: false, dailyLimit: 5, salonId: "s-1", day: "2026-08-01" });
    expect(result?.staff_member_id).toBe("fresh");
  });

  it("falls back to the first candidate on a thrown/rejected query (never blocks an otherwise-valid booking)", async () => {
    const db = { from: vi.fn(() => { throw new Error("db exploded"); }) };
    const candidates = [slot("slot-1", "a"), slot("slot-2", "b")];
    const result = await pickSlotForAnyStaff(db as any, candidates, { method: "least_busy", dailyLimitOn: false, dailyLimit: 5, salonId: "s-1", day: "2026-08-01" });
    expect(result).toBe(candidates[0]);
  });
});

// Zurich-day bounds: a booking between 00:00 and 02:00 Zurich time sits on the previous UTC day.
// The db stub filters real rows by the gte/lt/lte values it is given and, like Postgres with a UTC
// session, reads a bound without an offset as UTC.
function makeFilteringDb(rows: { staff_member_id: string; starts_at: string }[]) {
  return {
    from: () => {
      let lo = -Infinity;
      let hi = Infinity;
      const t = (v: string) => new Date(/(Z|[+-]\d\d:?\d\d)$/.test(v) ? v : `${v}Z`).getTime();
      const b: any = {};
      b.select = () => b;
      b.eq = () => b;
      b.in = () => b;
      b.gte = (_c: string, v: string) => { lo = t(v); return b; };
      b.lt = (_c: string, v: string) => { hi = t(v) - 1; return b; };
      b.lte = (_c: string, v: string) => { hi = t(v); return b; };
      const hit = () => rows.filter((r) => t(r.starts_at) >= lo && t(r.starts_at) <= hi);
      b.then = (ok: any, bad: any) => Promise.resolve({ data: hit(), count: hit().length }).then(ok, bad);
      return b;
    },
  };
}

describe("daily window is the Europe/Zurich calendar day, not the UTC day", () => {
  // [day, instant just after Zurich midnight, last instant of the Zurich day, first instant of the next day]
  const cases: [string, string, string, string, string][] = [
    ["winter (CET, UTC+1)", "2026-01-15", "2026-01-14T23:30:00Z", "2026-01-15T22:30:00Z", "2026-01-15T23:30:00Z"],
    ["summer (CEST, UTC+2)", "2026-07-15", "2026-07-14T22:30:00Z", "2026-07-15T21:30:00Z", "2026-07-15T22:30:00Z"],
    ["spring-forward day (23h)", "2026-03-29", "2026-03-28T23:30:00Z", "2026-03-29T21:30:00Z", "2026-03-29T22:30:00Z"],
    ["fall-back day (25h)", "2026-10-25", "2026-10-24T22:30:00Z", "2026-10-25T22:30:00Z", "2026-10-25T23:30:00Z"],
  ];
  for (const [name, day, early, late, nextDay] of cases) {
    it(`${name}: ${day} counts 00:30 and 23:30 Zurich, and not the first instant of the next Zurich day`, async () => {
      const count = (starts_at: string) =>
        countStaffBookingsOnDay(makeFilteringDb([{ staff_member_id: "a", starts_at }]) as any, "s", "a", day);
      expect(await count(early)).toBe(1);
      expect(await count(late)).toBe(1);
      expect(await count(nextDay)).toBe(0);
    });
  }

  it("pickSlotForAnyStaff caps on the same Zurich day (summer, booking at 00:30 Zurich)", async () => {
    // "a" already has 1 booking at 00:30 Zurich on 2026-07-15 (= 22:30Z on the 14th) and a limit of 1.
    const db = makeFilteringDb([{ staff_member_id: "a", starts_at: "2026-07-14T22:30:00Z" }]);
    const picked = await pickSlotForAnyStaff(db as any, [slot("sa", "a"), slot("sb", "b")], {
      method: "manual", dailyLimitOn: true, dailyLimit: 1, salonId: "s", day: "2026-07-15",
    });
    expect(picked?.staff_member_id).toBe("b");
  });
});
