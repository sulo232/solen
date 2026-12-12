// escapeHtml must not throw on a null/undefined value that slipped past the types: the email
// would otherwise fail to build and abort whatever sent it.
import { describe, it, expect } from "vitest";
import { escapeHtml } from "@/lib/email";

describe("escapeHtml", () => {
  it("escapes markup", () => expect(escapeHtml(`"><a href='x'>&`)).toBe("&quot;&gt;&lt;a href=&#39;x&#39;&gt;&amp;"));
  it("null and undefined become empty", () => {
    expect(escapeHtml(null)).toBe("");
    expect(escapeHtml(undefined)).toBe("");
  });
});
