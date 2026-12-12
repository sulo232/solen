// tests/lib/loyalty/perks.test.ts
//
// computeMemberDiscount: the pure Rappen calculator behind the Solen Plus member discount.
// Contract (lib/loyalty/perks.ts doc comments): discount = min(pct, waiver cap, our own
// commission, amount - Stripe minimum), never negative; charge and fee drop by the same amount
// so the salon payout is unchanged; fee never < 0; charge never < 50 Rappen.

import { describe, it, expect } from "vitest";
import { computeMemberDiscount, tierAtLeast } from "@/lib/loyalty/perks";

type Args = Parameters<typeof computeMemberDiscount>[0];
const base: Args = {
  amountRappen: 10000, // CHF 100
  commissionRappen: 500, // 5%
  tier: "gold",
  discountPct: 0.05,
  waiverRate: 0.02,
};
const calc = (o: Partial<Args> = {}) => computeMemberDiscount({ ...base, ...o });

describe("computeMemberDiscount", () => {
  it("applies the waiver cap when it is the smallest term (5% asked, 2% cap)", () => {
    expect(calc()).toEqual({
      discountRappen: 200,
      customerChargeRappen: 9800,
      applicationFeeRappen: 300,
      appliedTier: "gold",
    });
  });

  it("applies the raw percentage when it is the smallest term", () => {
    const r = calc({ discountPct: 0.01, waiverRate: 0.1 });
    expect(r.discountRappen).toBe(100);
    expect(r.appliedTier).toBe("gold");
  });

  it("never waives more than Solen's own commission", () => {
    const r = calc({ commissionRappen: 150, waiverRate: 0.5, discountPct: 0.5 });
    expect(r.discountRappen).toBe(150);
    expect(r.applicationFeeRappen).toBe(0);
  });

  it("never pushes the customer charge below the 50 Rappen Stripe minimum", () => {
    const r = calc({ amountRappen: 60, commissionRappen: 60, discountPct: 0.5, waiverRate: 1 });
    expect(r.discountRappen).toBe(10);
    expect(r.customerChargeRappen).toBe(50);
  });

  it("forgoes the discount entirely when the amount is already at the minimum", () => {
    const r = calc({ amountRappen: 50, commissionRappen: 50, discountPct: 0.5, waiverRate: 1 });
    expect(r).toEqual({ discountRappen: 0, customerChargeRappen: 50, applicationFeeRappen: 50, appliedTier: null });
  });

  it("honours a custom minChargeRappen floor", () => {
    const r = calc({ amountRappen: 1000, commissionRappen: 1000, discountPct: 0.5, waiverRate: 1, minChargeRappen: 900 });
    expect(r.discountRappen).toBe(100);
    expect(r.customerChargeRappen).toBe(900);
  });

  it("base tier earns nothing", () => {
    expect(calc({ tier: "base" })).toEqual({
      discountRappen: 0,
      customerChargeRappen: 10000,
      applicationFeeRappen: 500,
      appliedTier: null,
    });
  });

  it.each([0, -0.1, NaN])("discountPct %s gives no discount", (discountPct) => {
    expect(calc({ discountPct }).discountRappen).toBe(0);
    expect(calc({ discountPct }).appliedTier).toBeNull();
  });

  it.each([0, -100])("non-positive amount %s gives no discount and passes the amount through", (amountRappen) => {
    const r = calc({ amountRappen });
    expect(r.discountRappen).toBe(0);
    expect(r.customerChargeRappen).toBe(amountRappen);
  });

  it("a zero or negative waiver rate gives no discount (negative rate is not a surcharge)", () => {
    expect(calc({ waiverRate: 0 }).discountRappen).toBe(0);
    const neg = calc({ waiverRate: -0.5 });
    expect(neg.discountRappen).toBe(0);
    expect(neg.customerChargeRappen).toBe(10000);
  });

  it("zero or negative commission gives no discount and leaves the fee as given", () => {
    expect(calc({ commissionRappen: 0 }).discountRappen).toBe(0);
    const neg = calc({ commissionRappen: -20 });
    expect(neg.discountRappen).toBe(0);
    expect(neg.applicationFeeRappen).toBe(-20);
  });

  it("platinum is recorded as the funding tier", () => {
    expect(calc({ tier: "platinum" }).appliedTier).toBe("platinum");
  });

  it("rounds the raw discount to whole Rappen", () => {
    // 333 * 0.05 = 16.65 -> 17; cap 333*0.5 = 166.5 -> 167; commission 1000
    const r = calc({ amountRappen: 333, commissionRappen: 1000, discountPct: 0.05, waiverRate: 0.5 });
    expect(r.discountRappen).toBe(17);
    expect(Number.isInteger(r.customerChargeRappen)).toBe(true);
  });

  it("keeps the salon payout identity (charge - fee) unchanged across a sweep of inputs", () => {
    for (const amount of [50, 51, 99, 333, 1000, 5000, 123457]) {
      for (const commission of [0, 10, 100, 5000]) {
        for (const pct of [0.01, 0.05, 0.5, 1]) {
          for (const waiver of [0, 0.02, 1]) {
            const r = calc({ amountRappen: amount, commissionRappen: commission, discountPct: pct, waiverRate: waiver });
            expect(r.discountRappen).toBeGreaterThanOrEqual(0);
            expect(r.customerChargeRappen - r.applicationFeeRappen).toBe(amount - commission);
            if (r.discountRappen > 0) {
              expect(r.applicationFeeRappen).toBeGreaterThanOrEqual(0);
              expect(r.customerChargeRappen).toBeGreaterThanOrEqual(50);
            }
          }
        }
      }
    }
  });
});

describe("tierAtLeast", () => {
  it("orders base < gold < platinum", () => {
    expect(tierAtLeast("gold", "base")).toBe(true);
    expect(tierAtLeast("gold", "gold")).toBe(true);
    expect(tierAtLeast("gold", "platinum")).toBe(false);
    expect(tierAtLeast("base", "gold")).toBe(false);
    expect(tierAtLeast("platinum", "gold")).toBe(true);
  });
});
