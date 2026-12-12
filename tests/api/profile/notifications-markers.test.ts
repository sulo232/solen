// GET /api/profile/notifications: cron sent-once marker rows never reach the customer's feed or unread badge.
import { describe, it, expect, vi } from "vitest";

type Row = { id: string; user_id: string; type: string; title: string; body: string; read: boolean; created_at: string };
const rows: Row[] = [
  { id: "1", user_id: "u1", type: "booking_confirmed", title: "Buchung bestätigt", body: "", read: false, created_at: "2026-11-20" },
  { id: "2", user_id: "u1", type: "birthday_message", title: "Birthday message sent", body: "", read: false, created_at: "2026-11-21" },
  { id: "3", user_id: "u1", type: "rebooking_nudge", title: "Rebooking nudge sent", body: "", read: false, created_at: "2026-11-21" },
  { id: "4", user_id: "u1", type: "welcome_series_day0", title: "Welcome series email sent", body: "", read: false, created_at: "2026-11-21" },
  { id: "5", user_id: "u1", type: "salon_onboarding_day3", title: "Salon onboarding drip sent", body: "", read: false, created_at: "2026-11-21" },
  { id: "6", user_id: "u1", type: "review_prompt", title: "Wie war es?", body: "", read: true, created_at: "2026-11-19" },
  { id: "7", user_id: "u2", type: "booking_confirmed", title: "other user", body: "", read: false, created_at: "2026-11-22" },
];

// Minimal PostgREST-style builder that replays eq / not(in|like) filters over `rows`.
function query(head: boolean) {
  const preds: ((r: Row) => boolean)[] = [];
  const b: any = {
    eq: (c: keyof Row, v: unknown) => (preds.push((r) => r[c] === v), b),
    not: (c: keyof Row, op: string, v: string) => {
      if (op === "in") {
        const set = v.replace(/[()]/g, "").split(",");
        preds.push((r) => !set.includes(String(r[c])));
      } else if (op === "like") {
        const prefix = v.replace(/%$/, "");
        preds.push((r) => !String(r[c]).startsWith(prefix));
      } else throw new Error(`unsupported op ${op}`);
      return b;
    },
    order: () => b,
    limit: () => b,
    then: (res: (v: unknown) => unknown) => {
      const out = rows.filter((r) => preds.every((p) => p(r)));
      return Promise.resolve(head ? { count: out.length, error: null } : { data: out, error: null }).then(res);
    },
  };
  return b;
}

vi.mock("@/lib/ratelimit", () => ({ applyRateLimit: vi.fn(() => Promise.resolve(null)), generalLimiter: {} }));
vi.mock("@/lib/supabase", () => ({
  createServerSupabaseClient: () =>
    Promise.resolve({
      auth: { getUser: () => Promise.resolve({ data: { user: { id: "u1" } } }) },
      from: () => ({ select: (_c: string, opts?: { head?: boolean }) => query(!!opts?.head) }),
    }),
}));

import { GET } from "@/app/api/profile/notifications/route";

describe("GET /api/profile/notifications", () => {
  it("hides cron sent-once markers from the list and the unread count", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.items.map((i: Row) => i.id).sort()).toEqual(["1", "6"]);
    expect(json.unread).toBe(1);
  });
});
