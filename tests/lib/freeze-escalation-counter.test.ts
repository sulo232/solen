// freeze-escalation: the verification_warnings counter write after each warning email must be
// checked; a failed write reaches errors (run goes red) instead of silently repeating warning 1.
import { describe, it, expect, vi } from "vitest";
import { makeQueryBuilder } from "../helpers/supabase-stub";

vi.mock("@/lib/env", () => ({ getAppUrl: () => "https://solen.test" }));
vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn(() => Promise.resolve()),
  salonVerificationRequest: vi.fn(() => ({})),
  salonVerificationWarning: vi.fn(() => ({})),
  salonFrozen: vi.fn(() => ({})),
  customerBookingSuspended: vi.fn(() => ({})),
}));
vi.mock("@/lib/bookings/suspend-salon", () => ({
  cancelAndRefundSalonBookings: vi.fn(() => Promise.resolve({ errors: [], refundFailures: 0 })),
}));

import { runFreezeEscalation } from "@/lib/salons/freeze-escalation";

function admin(writeError: { message: string } | null) {
  return {
    from: (table: string) => {
      if (table === "salons") {
        const b = makeQueryBuilder({
          data: [{ id: "s1", name: "S", owner_id: "o1", verification_warnings: 0, last_verified_at: "2020-01-01T00:00:00Z" }],
          error: null,
        });
        b.update = vi.fn(() => makeQueryBuilder({ data: null, error: writeError }));
        return b;
      }
      return makeQueryBuilder({ data: [{ id: "o1", email: "o@x.ch", locale: "de" }], error: null });
    },
  } as any;
}

describe("runFreezeEscalation counter write", () => {
  it("control: write ok, warning counted, no errors", async () => {
    const r = await runFreezeEscalation(admin(null));
    expect(r).toMatchObject({ warned: 1, errors: [] });
  });
  it("write fails: reported, not counted as warned", async () => {
    const r = await runFreezeEscalation(admin({ message: "write boom" }));
    expect(r.warned).toBe(0);
    expect(r.errors.join(" ")).toContain("write boom");
  });
});
