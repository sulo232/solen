import { describe, expect, it } from "vitest";
import { isSafeRelativePath } from "@/lib/url-safety";

describe("isSafeRelativePath", () => {
  it.each(["/de/x", "/de/dashboard?x=1#a", "/"])("accepts %j", (p) => {
    expect(isSafeRelativePath(p)).toBe(true);
  });
  it.each(["/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "//evil.com", "/\\evil.com", "https://evil.com", "", "/\t/", "/\r/", "/\t/\t"])(
    "rejects %j",
    (p) => {
      expect(isSafeRelativePath(p)).toBe(false);
    },
  );
});
