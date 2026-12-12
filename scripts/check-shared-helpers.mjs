#!/usr/bin/env node
// scripts/check-shared-helpers.mjs
//
// "Reuse, don't duplicate", made checkable. Counts, per file, the places where code
// re-implements something a shared helper already owns, and fails when the count
// goes UP (a ratchet, like check-hardcoded-copy.mjs). Also fails on new leftover
// copies (Finder "page 2.tsx", *-v2.*, *-old.*, *.old.*, "x copy.tsx", *.bak, *.orig, *.backup.*) and new root debris
// (*.txt dumps, payload.json, temp_*), against a baseline of what exists today.
//
// PATTERNS (line regex over non-comment lines; the slot rule reads the whole chain). Owners are skipped.
//   (lib/bookings/authorize.ts is also skipped for admin + ownership: it picks the booking's actor)
//   inline-admin-check      role ===/!==/==/!= "admin", either  -> requireAdmin()        lib/auth/require.ts
//                           operand order, in app/api + lib
//   inline-salon-ownership  owner_id ===/!== comparison (either -> requireSalonAccess()  lib/auth/require.ts
//                           side) or any .eq("owner_id",..), in app/api + lib
//   inline-zurich-formatter any "Europe/Zurich" string literal  -> lib/time/**
//                           in app/api + lib (outside lib/time/)
//   slot-booked-write       availability_slots update/insert    -> claimSlot()           lib/bookings/claim-slot.ts
//                           that sets status "booked", app/api + lib
//   direct-forwarded-for    x-forwarded-for in app/             -> getClientIp()         lib/ratelimit.ts
//   new-stripe              new Stripe( outside lib/stripe.ts   -> getStripe()           lib/stripe.ts
//   supabase-createClient   createClient( outside lib/supabase*.ts and lib/supabase/
//                           (scripts/ is excluded: standalone CLI scripts build their own client)
//   new-ratelimit           new Ratelimit( outside lib/ratelimit.ts
//   inline-chf-currency     currency: "CHF" outside lib/format-currency.ts -> formatCurrency()
//
// A file legitimately needing one of these (a salon-list query is not an ownership
// check; a webhook may write its own slot) stays in the baseline. The gate only
// stops the number growing; it also fails when a count falls below its baseline or a
// baselined file is gone, so the gain is locked in (run --update-baseline in that commit).
//
// Usage:
//   node scripts/check-shared-helpers.mjs                  report
//   node scripts/check-shared-helpers.mjs --gate           exit 1 on any rise / new leftover / stale slack
//   node scripts/check-shared-helpers.mjs --update-baseline  rewrite baseline; REFUSES any increase, and a
//                                                          missing baseline or key unless --init
//   --init                                                 seed a missing file or absent keys only; never
//                                                          lifts the rise check (a legit raise = hand edit
//                                                          of the JSON, own commit, before/after + reason)
//   --root <dir> --baseline <file>                         scan another tree (used by the tests)
//   npm run check:shared-helpers | npm run gate:shared-helpers
//
// Last line: RATCHET_SHARED_HELPERS=<total violations> RATCHET_LEFTOVER_COPIES=<n>

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : null);
const ROOT = path.resolve(opt("--root") ?? path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const BASELINE = path.resolve(opt("--baseline") ?? path.join(ROOT, "scripts", "shared-helpers-baseline.json"));

const APP_CODE = ["app", "lib", "components", "components-legacy", "middleware.ts", "instrumentation.ts", "hooks"];

const API_LIB = ["app/api", "lib"];

const PATTERNS = [
  {
    id: "inline-admin-check",
    dirs: API_LIB,
    skipFile: /^lib\/(?:auth\/require|bookings\/authorize)\.ts$/, // authorize.ts resolves WHICH actor (customer/admin/salon) holds a booking, so it cannot call the throwing requireX helpers
    re: /\brole\s*(?:!==|===|!=|==)\s*["']admin["']|["']admin["']\s*(?:!==|===|!=|==)\s*[\w.?]*role\b/,
    use: "requireAdmin() from lib/auth/require.ts",
  },
  {
    id: "inline-salon-ownership",
    dirs: API_LIB,
    skipFile: /^lib\/(?:auth\/require|bookings\/authorize)\.ts$/, // authorize.ts resolves WHICH actor (customer/admin/salon) holds a booking, so it cannot call the throwing requireX helpers
    re: /owner_id\s*(?:!==|===|!=|==)|(?:!==|===|!=|==)\s*[\w.?]*owner_id\b|\.eq\(\s*["']owner_id["']/,
    use: "requireSalonAccess() from lib/auth/require.ts",
  },
  {
    id: "inline-zurich-formatter",
    dirs: API_LIB,
    skipFile: /^lib\/time\//,
    re: /["'`]Europe\/Zurich["'`]/,
    use: "the formatters/constants in lib/time/zurich.ts (add one there if missing)",
  },
  {
    id: "direct-forwarded-for",
    dirs: ["app"],
    re: /x-forwarded-for/i,
    use: "getClientIp() from lib/ratelimit.ts",
  },
  {
    id: "new-stripe",
    dirs: APP_CODE,
    skipFile: /^lib\/stripe\.ts$/,
    re: /\bnew Stripe\(/,
    use: "the client from lib/stripe.ts",
  },
  {
    id: "supabase-createClient",
    dirs: APP_CODE,
    skipFile: /^lib\/supabase(?:[^/]*\.ts$|\/)/,
    re: /\bcreateClient\(/,
    use: "the clients in lib/supabase.ts / lib/supabase-browser.ts / lib/supabase/",
  },
  {
    id: "new-ratelimit",
    dirs: APP_CODE,
    skipFile: /^lib\/ratelimit\.ts$/,
    re: /\bnew Ratelimit\(/,
    use: "a limiter exported from lib/ratelimit.ts, applied with applyRateLimit()",
  },
  {
    id: "inline-chf-currency",
    dirs: APP_CODE,
    skipFile: /^lib\/format-currency\.ts$/,
    re: /currency:\s*["']CHF/,
    use: "formatCurrency() from lib/format-currency.ts",
  },
  {
    id: "slot-booked-write",
    dirs: API_LIB,
    skipFile: /^lib\/bookings\/claim-slot\.ts$/,
    chain: true,
    use: "claimSlot() from lib/bookings/claim-slot.ts",
  },
];

const SCOPE_DIRS = ["app", "lib", "components", "components-legacy", "scripts"];
// Finder copy: any path segment ending " 2", " 3", or "name 2.ext".
const FINDER_COPY = / \d+(\.[^/]*)?$/;
// "copy" only as a Finder duplicate marker: "x copy.tsx", "x copy 2.tsx" (not CopyButton.tsx,
// copyright.ts, use-copy.ts, check-hardcoded-copy.mjs).
const LEFTOVER_NAME = [FINDER_COPY, /-v2\./i, /-old\./i, /\.old\./i, / copy(?: \d+)?\.[a-z0-9]+$/i, /\.bak$/i, /\.orig$/i, /\.backup\./i];
const ROOT_DEBRIS = [/\.txt$/i, /^payload\.json$/, /^temp_/];

const isLeftover = (rel) => {
  if (rel.includes("/")) {
    if (!SCOPE_DIRS.some((d) => rel.startsWith(d + "/"))) return false;
    const segs = rel.split("/");
    const base = segs[segs.length - 1];
    return segs.some((s) => FINDER_COPY.test(s)) || LEFTOVER_NAME.some((re) => re.test(base));
  }
  return ROOT_DEBRIS.some((re) => re.test(rel));
};

const isComment = (line) => {
  const s = line.trim();
  return s.startsWith("//") || s.startsWith("*") || s.startsWith("/*");
};

// Tracked + untracked (not ignored) files when ROOT is a git checkout, else a plain walk.
function listFiles() {
  if (existsSync(path.join(ROOT, ".git"))) {
    const out = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      cwd: ROOT,
      maxBuffer: 256 * 1024 * 1024,
    }).toString();
    return out.split("\0").filter((f) => f && existsSync(path.join(ROOT, f)));
  }
  const files = [];
  const walk = (dir) => {
    for (const e of readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === ".next" || e.name.startsWith(".")) continue;
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) walk(rel);
      else files.push(rel);
    }
  };
  walk("");
  return files;
}

// Whole-chain rule: .from("availability_slots") ... up to the statement's `;` that writes
// status "booked" through .update/.insert/.upsert. Reads the chain, so the status may sit
// lines below the .from(). shortcut: ends at the first `;` (a `;` inside a string cuts it
// short), upgrade to a parser if that ever misses a real write.
function slotBookedLines(lines) {
  const text = lines.join("\n");
  const hits = [];
  for (const m of text.matchAll(/\.from\(\s*["']availability_slots["']\s*\)/g)) {
    const end = text.indexOf(";", m.index);
    const chain = text.slice(m.index, end === -1 ? undefined : end);
    if (/\.(?:update|insert|upsert)\(/.test(chain) && /status:\s*["']booked["']/.test(chain)) {
      const line = text.slice(0, m.index).split("\n").length;
      if (!isComment(lines[line - 1])) hits.push(line);
    }
  }
  return hits;
}

function matchLines(pattern, lines) {
  if (pattern.chain) return slotBookedLines(lines);
  const hits = [];
  lines.forEach((line, i) => {
    if (!isComment(line) && pattern.re.test(line)) hits.push(i + 1);
  });
  return hits;
}

function scan() {
  const files = listFiles();
  const found = {}; // pattern id -> file -> [lines]
  for (const p of PATTERNS) found[p.id] = {};
  for (const rel of files) {
    if (!/\.(?:ts|tsx|mjs|js)$/.test(rel) || isLeftover(rel)) continue;
    let lines = null;
    for (const p of PATTERNS) {
      if (!p.dirs.some((d) => rel === d || rel.startsWith(d + "/"))) continue;
      if (p.skipFile?.test(rel)) continue;
      lines ??= readFileSync(path.join(ROOT, rel), "utf8").split("\n");
      const hits = matchLines(p, lines);
      if (hits.length) found[p.id][rel] = hits;
    }
  }
  return { found, leftovers: files.filter(isLeftover).sort() };
}

function selfTest() {
  const bad = [];
  const t = (name, got, want) => got !== want && bad.push(`${name}: expected ${want}, got ${got}`);
  const lines = (s) => s.split("\n");
  const pat = (id) => PATTERNS.find((p) => p.id === id);
  const hit = (id, src) => matchLines(pat(id), lines(src)).length;
  const admin = pat("inline-admin-check");
  t("admin hit", matchLines(admin, lines('if (profile?.role !== "admin") return;')).length, 1);
  t("admin comment skipped", matchLines(admin, lines('// profile?.role !== "admin"')).length, 0);
  t("admin helper not flagged", matchLines(admin, lines("const r = await requireAdmin();")).length, 0);
  t("slot update booked", slotBookedLines(lines('await admin.from("availability_slots")\n .update({ status: "booked" })\n .eq("id", x);')).length, 1);
  t("slot release not flagged", slotBookedLines(lines('await admin.from("availability_slots").update({ status: "available" }).eq("id", x);')).length, 0);
  t("admin ===", hit("inline-admin-check", 'if (role === "admin") x();'), 1);
  t("admin reversed", hit("inline-admin-check", 'if ("admin" !== profile?.role) x();'), 1);
  t("admin role word only", hit("inline-admin-check", 'const isAdmin = userRole === "admin";'), 0);
  t("owner reversed", hit("inline-salon-ownership", "if (user?.id === slot.owner_id) x();"), 1);
  t("owner bare eq", hit("inline-salon-ownership", '.eq("owner_id", user.id)'), 1);
  t("zurich constant", hit("inline-zurich-formatter", "const TZ = 'Europe/Zurich';"), 1);
  t("ratelimit", hit("new-ratelimit", "const l = new Ratelimit({ redis });"), 1);
  t("chf", hit("inline-chf-currency", 'new Intl.NumberFormat("de-CH", { currency: "CHF" })'), 1);
  t("leftover copy", isLeftover("app/Foo copy.tsx"), true);
  t("leftover copy 2", isLeftover("app/Foo copy 2.tsx"), true);
  t("use-copy ok", isLeftover("lib/use-copy.ts"), false);
  t("ui-copy ok", isLeftover("lib/ui-copy.ts"), false);
  t("check-copy ok", isLeftover("scripts/check-copy.mjs"), false);
  t("leftover .old.", isLeftover("components/Button.old.tsx"), true);
  t("leftover .orig", isLeftover("lib/foo.orig"), true);
  t("leftover .backup.", isLeftover("lib/foo.backup.ts"), true);
  t("CopyButton ok", isLeftover("components/CopyButton.tsx"), false);
  t("copyright ok", isLeftover("lib/copyright.ts"), false);
  t("hardcoded-copy ok", isLeftover("scripts/check-hardcoded-copy.mjs"), false);
  t("leftover finder", isLeftover("app/api/x/page 2.tsx"), true);
  t("leftover plain", isLeftover("app/api/x/page.tsx"), false);
  t("leftover root txt", isLeftover("tsc_out.txt"), true);
  t("leftover robots in public", isLeftover("public/robots.txt"), false);
  return bad;
}

const broken = selfTest();
if (broken.length) {
  console.error("check-shared-helpers: THE DETECTOR ITSELF IS BROKEN, ignore any count below.");
  broken.forEach((b) => console.error("  " + b));
  process.exit(2);
}

const { found, leftovers } = scan();
const counts = {}; // id -> file -> n
for (const id of Object.keys(found)) {
  counts[id] = Object.fromEntries(Object.entries(found[id]).map(([f, l]) => [f, l.length]));
}
const total = (c) => Object.values(c).reduce((a, b) => a + b, 0);
const read = () => {
  if (!existsSync(BASELINE)) return null;
  try {
    return JSON.parse(readFileSync(BASELINE, "utf8"));
  } catch (e) {
    console.error(`check-shared-helpers: baseline ${BASELINE} is not valid JSON (${e.message}); restore it from git.`);
    process.exit(1);
  }
};
const base = read();

// Everything that rose above the baseline: [pattern id, file, was, now].
function rises() {
  const out = [];
  for (const p of PATTERNS) {
    for (const [file, n] of Object.entries(counts[p.id])) {
      const was = base?.patterns?.[p.id]?.[file] ?? 0;
      if (n > was) out.push({ p, file, was, now: n });
    }
  }
  return out;
}
const newLeftovers = () => leftovers.filter((f) => !(base?.leftovers ?? []).includes(f));

if (flag("--update-baseline")) {
  const absent = !base || !base.leftovers || PATTERNS.some((p) => !base.patterns?.[p.id]);
  if (absent && !flag("--init")) {
    console.error(
      `check-shared-helpers: ${!base ? "no baseline file" : "baseline lacks a key"} (${BASELINE}); seeding is explicit: ` +
        "--update-baseline --init (a census correction, never a way to raise a count)."
    );
    process.exit(1);
  }
  if (base) {
    // Applies to every key/leftovers list the baseline already has, --init or not: --init only
    // seeds a missing file or absent keys. A legit raise is a hand edit of the JSON in its own commit.
    const r = rises().filter((x) => base.patterns?.[x.p.id]);
    const nl = base.leftovers ? newLeftovers() : [];
    if (r.length || nl.length) {
      console.error("check-shared-helpers: refusing to RAISE the baseline; --update-baseline only lowers it.");
      r.forEach((x) => console.error(`  ${x.p.id}: ${x.file} ${x.was} -> ${x.now}`));
      nl.forEach((f) => console.error(`  leftover: ${f}`));
      process.exit(1);
    }
  }
  const out = { patterns: counts, leftovers };
  writeFileSync(BASELINE, JSON.stringify(out, null, 1) + "\n");
  console.log(`check-shared-helpers: baseline written (${PATTERNS.map((p) => `${p.id}=${total(counts[p.id])}`).join(", ")}, leftovers=${leftovers.length}).`);
  process.exit(0);
}

if (!base) {
  console.error(`check-shared-helpers: no baseline at ${BASELINE}; run with --update-baseline once.`);
  process.exit(1);
}

console.log("Shared-helper census (lines that re-implement a shared helper):");
for (const p of PATTERNS) {
  const b = total(base.patterns?.[p.id] ?? {});
  const now = total(counts[p.id]);
  console.log(`  ${p.id.padEnd(24)} ${String(now).padStart(4)} in ${String(Object.keys(counts[p.id]).length).padStart(3)} files (baseline ${b})  -> ${p.use}`);
}
console.log(`  leftover copies/debris   ${String(leftovers.length).padStart(4)} (baseline ${(base.leftovers ?? []).length})`);
console.log(`RATCHET_SHARED_HELPERS=${PATTERNS.reduce((a, p) => a + total(counts[p.id]), 0)} RATCHET_LEFTOVER_COPIES=${leftovers.length}`);

const r = rises();
const nl = newLeftovers();
// Stale slack: a count below its baseline (or a baselined file that is gone) would let the
// number creep back up unseen, so the gate fails until the baseline is lowered in the same commit.
const stale = [];
for (const p of PATTERNS) {
  for (const [file, was] of Object.entries(base.patterns?.[p.id] ?? {})) {
    const now = counts[p.id][file] ?? 0;
    if (now < was) stale.push(`${p.id}: ${file} ${was} -> ${now}${now ? "" : " (file gone or clean)"}`);
  }
}
for (const f of base.leftovers ?? []) if (!leftovers.includes(f)) stale.push(`leftover gone: ${f}`);
if (stale.length) {
  console.error(`\ncheck-shared-helpers: ${stale.length} baseline entr${stale.length === 1 ? "y" : "ies"} below baseline (a gain, but not locked in).`);
  stale.forEach((x) => console.error("  " + x));
  console.error("  Run `node scripts/check-shared-helpers.mjs --update-baseline` and commit scripts/shared-helpers-baseline.json in the same commit.");
  if (flag("--gate")) process.exit(1);
}

if (r.length || nl.length) {
  console.error(`\ncheck-shared-helpers: ${r.length + nl.length} NEW violation(s).`);
  for (const x of r) {
    console.error(`  ${x.p.id}: ${x.file} (${x.was} -> ${x.now}) at line(s) ${found[x.p.id][x.file].join(", ")}`);
    console.error(`      use ${x.p.use}`);
  }
  for (const f of nl) console.error(`  leftover: ${f}\n      delete it (Finder copy / dump / debris), or rename to its real name`);
  if (flag("--gate")) process.exit(1);
} else if (!stale.length) {
  console.log("check-shared-helpers: OK, nothing above baseline.");
}
