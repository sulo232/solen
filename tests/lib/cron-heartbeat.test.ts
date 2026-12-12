import { describe, it, expect } from "vitest";
import { findOverdueCrons } from "@/lib/cron-heartbeat";

describe("findOverdueCrons", () => {
  const now = Date.parse("2026-11-22T12:00:00Z");
  it("flags recurring-bookings and salon-freeze-escalation when they never ran", () => {
    expect(findOverdueCrons({}, now)).toEqual(expect.arrayContaining(["recurring-bookings", "salon-freeze-escalation"]));
  });
  it("does not flag them when they ran within 2x their interval", () => {
    const overdue = findOverdueCrons({
      "recurring-bookings": "2026-11-22T00:01:00Z",
      "salon-freeze-escalation": "2026-11-01T00:00:00Z",
    }, now);
    expect(overdue).not.toContain("recurring-bookings");
    expect(overdue).not.toContain("salon-freeze-escalation");
  });
  it("flags recurring-bookings when its last run is older than 2 days", () => {
    expect(findOverdueCrons({ "recurring-bookings": "2026-11-19T00:01:00Z" }, now)).toContain("recurring-bookings");
  });
});
