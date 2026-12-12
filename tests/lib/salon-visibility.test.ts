// isViewerAdmin: a failed role read is "false" by default (page/route callers just 404), but a
// caller that makes a lasting decision on it (the recurring cron) can ask for the error to throw.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { makeQueryBuilder } from "../helpers/supabase-stub";

let result: { data: unknown; error: { message: string } | null } = { data: null, error: null };
vi.mock("@/lib/supabase", () => ({
  createAdminSupabaseClient: () => ({ from: () => makeQueryBuilder(result as never) }),
}));

import { isViewerAdmin } from "@/lib/salon-visibility";

describe("isViewerAdmin", () => {
  beforeEach(() => { result = { data: null, error: null }; });

  it("admin role: true; other role or no profile: false", async () => {
    result = { data: { role: "admin" }, error: null };
    expect(await isViewerAdmin("u1")).toBe(true);
    result = { data: { role: "customer" }, error: null };
    expect(await isViewerAdmin("u1")).toBe(false);
    result = { data: null, error: null };
    expect(await isViewerAdmin("u1", { throwOnError: true })).toBe(false);
  });

  it("read error: false by default (unchanged for page and route callers)", async () => {
    result = { data: null, error: { message: "db down" } };
    expect(await isViewerAdmin("u1")).toBe(false);
  });

  it("read error with throwOnError: throws the DB message", async () => {
    result = { data: null, error: { message: "db down" } };
    await expect(isViewerAdmin("u1", { throwOnError: true })).rejects.toThrow("admin role read failed: db down");
  });
});
