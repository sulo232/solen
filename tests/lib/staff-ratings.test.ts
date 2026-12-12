import { describe, expect, it } from "vitest";
import { loadStaffRatings } from "@/lib/staff-ratings";

const STAFF = "33333333-3333-4333-8333-333333333333";

// Minimal reviews client: resolves to the scripted rows and the total the server says matched.
function db(rows: { staff_member_id: string; rating: number }[], count: number | null) {
  const q: any = {
    select: (_cols: string, opts?: { count?: string }) => { q.opts = opts; return q; },
    eq: () => q, in: () => q,
    then: (res: any) => Promise.resolve({ data: rows, error: null, count: q.opts?.count === "exact" ? count : null }).then(res),
  };
  return { from: () => q } as any;
}

describe("loadStaffRatings", () => {
  it("averages the visible own-salon reviews", async () => {
    const { ratings, error } = await loadStaffRatings(db([{ staff_member_id: STAFF, rating: 5 }, { staff_member_id: STAFF, rating: 4 }], 2), "salon", [STAFF]);
    expect(error).toBeNull();
    expect(ratings.get(STAFF)).toEqual({ average_rating: 4.5, review_count: 2 });
  });

  it("reports an error instead of a wrong average when the row cap truncated the answer", async () => {
    const { ratings, error } = await loadStaffRatings(db([{ staff_member_id: STAFF, rating: 5 }], 1500), "salon", [STAFF]);
    expect(error).toBeTruthy();
    expect(ratings.size).toBe(0);
  });
});
