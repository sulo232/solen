import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const REPO = path.resolve(__dirname, "../..");
const SCRIPT = path.join(REPO, "scripts/check-shared-helpers.mjs");

type Run = { code: number; out: string };
function run(args: string[]): Run {
  try {
    const out = execFileSync("node", [SCRIPT, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { code: 0, out };
  } catch (e) {
    const err = e as { status: number; stdout: string; stderr: string };
    return { code: err.status, out: err.stdout + err.stderr };
  }
}

// A scratch tree (not a git checkout, so the script walks the filesystem) with one clean
// admin route; the script runs against it via --root/--baseline, never against the real tree.
let root: string;
let baseline: string;
const args = (...more: string[]) => ["--root", root, "--baseline", baseline, ...more];
const put = (rel: string, body: string) => {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), body);
};
// Seed a fresh baseline from the tree as it is now (a missing baseline needs the explicit --init).
const seed = () => {
  rmSync(baseline, { force: true });
  expect(run(args("--update-baseline", "--init")).code).toBe(0);
};
const CLEAN = 'const r = await requireAdmin();\nif (r instanceof NextResponse) return r;\n';
const INLINE = 'if (profile?.role !== "admin") return NextResponse.json({}, { status: 403 });\n';

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "shared-helpers-"));
  baseline = path.join(root, "baseline.json");
  put("app/api/admin/clean/route.ts", CLEAN);
  expect(run(args("--update-baseline", "--init")).code).toBe(0);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("check-shared-helpers", () => {
  it("passes on the real tree at its committed baseline", () => {
    const r = run(["--gate"]);
    expect(r.out).toContain("nothing above baseline");
    expect(r.code).toBe(0);
  });

  it("passes on the clean scratch tree (contrast case)", () => {
    expect(run(args("--gate")).code).toBe(0);
  });

  it("fails when a new route inlines role !== \"admin\", naming file:line and requireAdmin", () => {
    put("app/api/admin/new-thing/route.ts", "export async function GET() {\n" + INLINE + "}\n");
    const r = run(args("--gate"));
    expect(r.code).toBe(1);
    expect(r.out).toContain("inline-admin-check: app/api/admin/new-thing/route.ts");
    expect(r.out).toContain("line(s) 2");
    expect(r.out).toContain("requireAdmin()");
  });

  it("fails when a baselined file gains a second inline check", () => {
    put("app/api/admin/old/route.ts", INLINE);
    seed();
    expect(run(args("--gate")).code).toBe(0);
    put("app/api/admin/old/route.ts", INLINE + INLINE);
    const r = run(args("--gate"));
    expect(r.code).toBe(1);
    expect(r.out).toContain("(1 -> 2)");
  });

  it("fails on a Finder copy like 'foo 2.tsx' under app/", () => {
    put("app/foo 2.tsx", "export default function Foo() { return null; }\n");
    const r = run(args("--gate"));
    expect(r.code).toBe(1);
    expect(r.out).toContain("leftover: app/foo 2.tsx");
  });

  it("fails on new root debris but not on public/robots.txt", () => {
    put("public/robots.txt", "User-agent: *\n");
    expect(run(args("--gate")).code).toBe(0);
    put("tsc_out.txt", "error TS1\n");
    const r = run(args("--gate"));
    expect(r.code).toBe(1);
    expect(r.out).toContain("leftover: tsc_out.txt");
  });

  it("flags a booked-slot write outside claimSlot but not releasing a slot", () => {
    put("app/api/a/route.ts", 'await admin.from("availability_slots").update({ status: "available" }).eq("id", x);\n');
    expect(run(args("--gate")).code).toBe(0);
    put("app/api/b/route.ts", 'await admin.from("availability_slots")\n  .update({ status: "booked" })\n  .eq("id", x);\n');
    const r = run(args("--gate"));
    expect(r.code).toBe(1);
    expect(r.out).toContain("slot-booked-write: app/api/b/route.ts");
    expect(r.out).toContain("claimSlot()");
  });

  it("--update-baseline refuses an increase and leaves the baseline untouched", () => {
    const before = readFileSync(baseline, "utf8");
    put("app/api/admin/new-thing/route.ts", INLINE);
    const r = run(args("--update-baseline"));
    expect(r.code).toBe(1);
    expect(r.out).toContain("refusing to RAISE");
    expect(readFileSync(baseline, "utf8")).toBe(before);
  });

  it("--update-baseline accepts a decrease", () => {
    put("app/api/admin/old/route.ts", INLINE);
    seed();
    expect(readFileSync(baseline, "utf8")).toContain("app/api/admin/old/route.ts");
    rmSync(path.join(root, "app/api/admin/old"), { recursive: true });
    expect(run(args("--update-baseline")).code).toBe(0);
    expect(readFileSync(baseline, "utf8")).not.toContain("app/api/admin/old/route.ts");
  });
  // Planted violation per newly caught form: the gate must fail and name the pattern id.
  it.each([
    ["role === admin", "app/api/x/route.ts", 'if (profile.role === "admin") run();\n', "inline-admin-check"],
    ["reversed admin operands", "app/api/x/route.ts", 'if ("admin" !== profile?.role) return;\n', "inline-admin-check"],
    ["user.id === x.owner_id", "app/api/x/route.ts", "if (user?.id === slot.owner_id) run();\n", "inline-salon-ownership"],
    ["bare .eq(owner_id)", "app/api/x/route.ts", 'const q = admin.from("salons").select("id").eq("owner_id", user.id);\n', "inline-salon-ownership"],
    ["Zurich TZ constant", "app/api/x/route.ts", "const TZ = 'Europe/Zurich';\n", "inline-zurich-formatter"],
    ["Zurich in lib/", "lib/x.ts", 'export const fmt = new Intl.DateTimeFormat("de", {\n  timeZone: "Europe/Zurich",\n});\n', "inline-zurich-formatter"],
    ["admin check in lib/", "lib/x.ts", 'export const isA = (p) => p.role === "admin";\n', "inline-admin-check"],
    ["new Ratelimit(", "app/api/x/route.ts", "const l = new Ratelimit({ redis, limiter: Ratelimit.fixedWindow(1, '1 m') });\n", "new-ratelimit"],
    ["currency CHF", "components/x.tsx", 'const f = new Intl.NumberFormat("de-CH", { style: "currency", currency: "CHF" });\n', "inline-chf-currency"],
    ["createClient outside lib/supabase", "lib/other/x.ts", "const c = createClient(url, key);\n", "supabase-createClient"],
  ])("fails on %s", (_name, file, body, id) => {
    put(file, body);
    const r = run(args("--gate"));
    expect(r.code).toBe(1);
    expect(r.out).toContain(`${id}: ${file}`);
  });

  it.each([
    "app/Foo copy.tsx",
    "app/Foo copy 2.tsx",
    "components/Button.old.tsx",
    "lib/foo.orig",
    "lib/foo.backup.ts",
  ])("fails on leftover %s", (file) => {
    put(file, "export {};\n");
    const r = run(args("--gate"));
    expect(r.code).toBe(1);
    expect(r.out).toContain(`leftover: ${file}`);
  });

  it("passes on CopyButton.tsx, copyright.ts, use-copy.ts, ui-copy.ts, check-copy.mjs, check-hardcoded-copy.mjs and the owner files in lib/", () => {
    put("components/CopyButton.tsx", "export default function CopyButton() { return null; }\n");
    put("lib/copyright.ts", "export const c = 1;\n");
    put("lib/use-copy.ts", "export const c = 1;\n");
    put("lib/ui-copy.ts", "export const c = 1;\n");
    put("scripts/check-copy.mjs", "export {};\n");
    put("scripts/check-hardcoded-copy.mjs", "export {};\n");
    put("lib/auth/require.ts", 'if (profile?.role !== "admin") {}\nif (salon.owner_id !== user.id) {}\n');
    put("lib/time/zurich.ts", 'export const TZ = "Europe/Zurich";\n');
    put("lib/bookings/claim-slot.ts", 'await admin.from("availability_slots").update({ status: "booked" }).eq("id", x);\n');
    put("lib/ratelimit.ts", "export const l = new Ratelimit({ redis });\n");
    put("lib/format-currency.ts", 'new Intl.NumberFormat("de-CH", { currency: "CHF" });\n');
    put("lib/supabase/server.ts", "export const c = createClient(url, key);\n");
    put("lib/supabase-browser.ts", "export const c = createClient(url, key);\n");
    const r = run(args("--gate"));
    expect(r.out).toContain("nothing above baseline");
    expect(r.code).toBe(0);
  });

  it("--gate fails when a count fell below its baseline, telling the author to update the baseline", () => {
    put("app/api/admin/old/route.ts", INLINE + INLINE);
    seed();
    put("app/api/admin/old/route.ts", INLINE);
    const r = run(args("--gate"));
    expect(r.code).toBe(1);
    expect(r.out).toContain("app/api/admin/old/route.ts 2 -> 1");
    expect(r.out).toContain("--update-baseline");
    expect(run(args("--update-baseline")).code).toBe(0);
    expect(run(args("--gate")).code).toBe(0);
  });

  it("--gate fails when a baselined file is gone, and when a baselined leftover is gone", () => {
    put("app/api/admin/old/route.ts", INLINE);
    put("app/foo 2.tsx", "export {};\n");
    seed();
    expect(run(args("--gate")).code).toBe(0);
    rmSync(path.join(root, "app/api/admin/old"), { recursive: true });
    let r = run(args("--gate"));
    expect(r.code).toBe(1);
    expect(r.out).toContain("app/api/admin/old/route.ts 1 -> 0");
    rmSync(path.join(root, "app/foo 2.tsx"));
    r = run(args("--gate"));
    expect(r.out).toContain("leftover gone: app/foo 2.tsx");
  });

  it("--update-baseline refuses a missing baseline or an absent key without --init", () => {
    rmSync(baseline, { force: true });
    let r = run(args("--update-baseline"));
    expect(r.code).toBe(1);
    expect(r.out).toContain("--init");
    expect(existsSync(baseline)).toBe(false);
    expect(run(args("--update-baseline", "--init")).code).toBe(0);
    // A baseline from before a pattern existed lacks that key.
    const old = JSON.parse(readFileSync(baseline, "utf8"));
    delete old.patterns["new-ratelimit"];
    writeFileSync(baseline, JSON.stringify(old));
    r = run(args("--update-baseline"));
    expect(r.code).toBe(1);
    expect(r.out).toContain("lacks a key");
    expect(JSON.parse(readFileSync(baseline, "utf8")).patterns["new-ratelimit"]).toBeUndefined();
  });

  it("--update-baseline --init cannot raise a complete baseline", () => {
    put("app/api/admin/a/route.ts", INLINE + INLINE);
    seed();
    const before = readFileSync(baseline, "utf8");
    put("app/api/admin/a/route.ts", INLINE + INLINE + INLINE);
    const r = run(args("--update-baseline", "--init"));
    expect(r.code).toBe(1);
    expect(r.out).toContain("refusing to RAISE");
    expect(readFileSync(baseline, "utf8")).toBe(before);
    put("app/foo copy 2.tsx", "export {};\n");
    expect(run(args("--update-baseline", "--init")).code).toBe(1);
  });

  it("a corrupt baseline prints a one-line error, not a stack trace, and exits 1", () => {
    writeFileSync(baseline, "{ not json");
    const r = run(args("--gate"));
    expect(r.code).toBe(1);
    expect(r.out).toContain("not valid JSON");
    expect(r.out).not.toContain("    at ");
  });
});
