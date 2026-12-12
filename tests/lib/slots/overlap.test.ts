// tests/lib/slots/overlap.test.ts
//
// classifyOverlapBlocks (lib/slots/overlap.ts): which slot ids a capacity-N station/chair pass
// blocks. Pure function, no mocks. A slot is blocked when the slots overlapping it (itself
// included) exceed capacity; the buffer extends only the END of the slot being judged.

import { describe, it, expect } from "vitest";
import { classifyOverlapBlocks, type OverlapSlot } from "@/lib/slots/overlap";

const MIN = 60_000;
const BASE = Date.parse("2026-11-20T09:00:00Z");
const at = (m: number) => new Date(BASE + m * MIN).toISOString();
const slot = (id: string, startMin: number, endMin: number): OverlapSlot => ({ id, starts_at: at(startMin), ends_at: at(endMin) });
const ids = (s: Set<string>) => [...s].sort();

describe("capacity N", () => {
  it("nothing is blocked while concurrent slots stay within capacity", () => {
    expect(ids(classifyOverlapBlocks([slot("a", 0, 60), slot("b", 0, 60)], 0, 2))).toEqual([]);
  });

  it("capacity 1: two overlapping slots block each other", () => {
    expect(ids(classifyOverlapBlocks([slot("a", 0, 60), slot("b", 30, 90)], 0, 1))).toEqual(["a", "b"]);
  });

  it("capacity 2: a third mutually-overlapping slot blocks all three", () => {
    const s = [slot("a", 0, 60), slot("b", 10, 70), slot("c", 20, 80)];
    expect(ids(classifyOverlapBlocks(s, 0, 2))).toEqual(["a", "b", "c"]);
    expect(ids(classifyOverlapBlocks(s, 0, 3))).toEqual([]);
  });

  it("capacity 2: only the slot that meets two others is blocked (chain a-b-c)", () => {
    // a 0-60, b 30-90, c 60-120: b overlaps a and c (3 in total); a and c only overlap b (2).
    expect(ids(classifyOverlapBlocks([slot("a", 0, 60), slot("b", 30, 90), slot("c", 60, 120)], 0, 2))).toEqual(["b"]);
  });

  it("a lone slot and an empty list are never blocked, even at capacity 1", () => {
    expect(classifyOverlapBlocks([slot("a", 0, 60)], 0, 1).size).toBe(0);
    expect(classifyOverlapBlocks([], 0, 1).size).toBe(0);
  });
});

describe("back-to-back slots", () => {
  it("end == start does not overlap: capacity 1 blocks neither", () => {
    expect(classifyOverlapBlocks([slot("a", 0, 60), slot("b", 60, 120)], 0, 1).size).toBe(0);
  });

  it("contrast: one minute of overlap does block", () => {
    expect(ids(classifyOverlapBlocks([slot("a", 0, 60), slot("b", 59, 120)], 0, 1))).toEqual(["a", "b"]);
  });
});

describe("buffer", () => {
  const buf = 15 * MIN;

  it("a slot starting inside the buffer after another's end counts as concurrent with THAT slot only (asymmetric)", () => {
    // b starts at the end of a: a's buffered end (+15) reaches b, but b's window does not reach back to a.
    expect(ids(classifyOverlapBlocks([slot("a", 0, 60), slot("b", 60, 120)], buf, 1))).toEqual(["a"]);
  });

  it("a slot starting exactly at end + buffer is not concurrent", () => {
    expect(classifyOverlapBlocks([slot("a", 0, 60), slot("b", 75, 135)], buf, 1).size).toBe(0);
    expect(ids(classifyOverlapBlocks([slot("a", 0, 60), slot("b", 74, 135)], buf, 1))).toEqual(["a"]);
  });

  it("with a larger capacity the buffer still only counts toward the judged slot", () => {
    expect(classifyOverlapBlocks([slot("a", 0, 60), slot("b", 60, 120)], buf, 2).size).toBe(0);
  });
});

describe("one stylist, many service rows at the same time", () => {
  // Pinned as TODAY's behaviour, not as the intent: slots are one row per service and the helper
  // has no staff grouping, so 11 rows of one stylist at one time count as 11 occupied stations.
  // Known issue: _tasks/INCOMPLETE_FEATURES.md "Station and chair capacity limits cannot block
  // correctly (2026-11-17)", point (b). When the pass counts distinct stylists per time, this
  // test must change with it.
  const rows = Array.from({ length: 11 }, (_, i) => slot(`svc${i}`, 0, 60));

  it("11 rows at one time exceed capacity 10 and all 11 are blocked", () => {
    expect(classifyOverlapBlocks(rows, 0, 10).size).toBe(11);
  });

  it("they fit capacity 11 (rows, not stylists, are what is counted)", () => {
    expect(classifyOverlapBlocks(rows, 0, 11).size).toBe(0);
  });
});

describe("agrees with the original O(n^2) definition", () => {
  // concurrent(X) = { S != X : S.start < X.end + buffer AND S.end > X.start }; blocked when count + 1 > capacity.
  const bruteForce = (slots: OverlapSlot[], bufferMs: number, capacity: number) => {
    const out = new Set<string>();
    for (const x of slots) {
      const xs = Date.parse(x.starts_at), xe = Date.parse(x.ends_at);
      const n = slots.filter((s) => s !== x && Date.parse(s.starts_at) < xe + bufferMs && Date.parse(s.ends_at) > xs).length;
      if (n + 1 > capacity) out.add(x.id);
    }
    return out;
  };

  it("on 40 seeded random sets with varying buffer and capacity", () => {
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    for (let run = 0; run < 40; run++) {
      const slots = Array.from({ length: 60 }, (_, i) => {
        const start = Math.floor(rnd() * 20) * 15;
        return slot(`s${i}`, start, start + (1 + Math.floor(rnd() * 8)) * 15);
      });
      const buffer = Math.floor(rnd() * 3) * 15 * MIN;
      const capacity = 1 + Math.floor(rnd() * 5);
      expect(ids(classifyOverlapBlocks(slots, buffer, capacity))).toEqual(ids(bruteForce(slots, buffer, capacity)));
    }
  });
});
