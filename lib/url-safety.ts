// Shared open-redirect guard for any "redirect"/"next"/"to" query param a route or page
// resolves into a Location header or a client-side redirect. Only an internal relative
// path is safe to send a user to; everything else must fall back to a known-safe default.
export function isSafeRelativePath(path: string): boolean {
  // WHATWG URL parsing treats a backslash like a forward slash, so "/\evil.com" would
  // otherwise pass a bare startsWith("/") check yet resolve to an external origin.
  // The URL parser also strips tab/CR/LF, so "/\t/evil.com" becomes "//evil.com"; resolving
  // against a dummy origin catches that and any other parser quirk.
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return false;
  try {
    return new URL(path, "https://x.invalid").origin === "https://x.invalid";
  } catch {
    return false; // e.g. "/\t/" parses as "//" with an empty host and throws
  }
}
