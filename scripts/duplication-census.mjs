#!/usr/bin/env node
//
// fe-04: structural code-duplication census over app/ + components/ +
// components-legacy/. This targets LOGIC/JSX duplication, a distinct failure
// mode from solen-drift-check's token-level (hex/spacing/duration) drift.
//
// The registry itself (_design-system/COMPONENT_REGISTRY.md) documents at
// least 5 confirmed historical duplication incidents (PriceFrom, SeeAllButton,
// Avatar, RatingStars, FilterBar) each found only by a human doing a manual
// sweep, months or longer after the duplicate shipped. This runs the same
// class of check (jscpd) automatically, ratcheted the same way the lint/tsc/
// audit jobs in quality.yml already are: fails only when the clone count goes
// UP from the baseline recorded below, never a blanket zero (a large existing
// codebase always carries some legitimate near-duplication).
//
//   Run: node scripts/duplication-census.mjs
//   Machine-readable summary on the last line: RATCHET_DUPLICATION_CLONES=<n>
//
// ROUTES MODE (--routes): the same census over lib/ + app/api at a much lower
// minimum (8 lines / 50 tokens), because the duplication that tangles the
// backend is a SHORT repeated preamble (auth, role check, salon-ownership
// check), not a 30-line block. Measured 2026-11-17 over lib + app/api:
//   min-lines/min-tokens   clones   inline-admin-check files covered (of 63)
//   6 / 40                   753     59
//   8 / 50  (chosen)         487     58
//   10 / 60                  338     54
//   12 / 80                  231     50
// 8/50 finds 92% of the inline `role !== "admin"` preambles; 6/40 adds one
// file for 55% more clones. Summary line: RATCHET_DUPLICATION_ROUTES_CLONES=<n>
//
// LOCAL RATCHET (--gate, optional --update-baseline which only lowers): the
// counts live in scripts/duplication-baseline.json. The default mode's number
// there (289) is the local jscpd 5.x measurement; the 67 in quality.yml predates
// it and is left untouched, so default mode WITHOUT flags behaves exactly as before.
//
//   node scripts/duplication-census.mjs --gate
//   node scripts/duplication-census.mjs --routes --gate
//   --update-baseline refuses a missing baseline file or key unless --init is also passed.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO_ROOT } from "./lib/scan-surface.mjs";

// IMPORTANT: pass these as three SEPARATE non-overlapping paths. Passing an
// already-nested path alongside its parent (e.g. "app" AND "app/[locale]")
// makes jscpd scan the overlapping files twice, comparing each file against
// its own second copy and reporting every file as 100% duplicated with
// itself -- this inflated an early manual run of this exact check from a
// real ~2% duplication rate to a false 27.8%. app/, components/, and
// components-legacy/ are disjoint, so this is safe.
const ROUTES = process.argv.includes("--routes");
const SCAN_DIRS = ROUTES ? ["lib", "app/api"] : ["app", "components", "components-legacy"];
const MIN_LINES = ROUTES ? 8 : 30;
const MIN_TOKENS = ROUTES ? 50 : 15;
const KEY = ROUTES ? "routes" : "census";
const BASELINE_FILE = join(REPO_ROOT, "scripts", "duplication-baseline.json");

function main() {
  const outDir = mkdtempSync(join(tmpdir(), "jscpd-"));
  try {
    execFileSync(
      "npx",
      [
        "jscpd",
        ...SCAN_DIRS,
        "--min-lines",
        String(MIN_LINES),
        "--min-tokens",
        String(MIN_TOKENS),
        "--reporters",
        "json",
        "--output",
        outDir,
        "--silent",
        // jscpd exits non-zero by default once it finds ANY clone (its own
        // "threshold" gate defaults to 0%); this script owns the ratchet
        // decision instead, so let jscpd always exit 0 and read its report.
        "--threshold",
        "100",
      ],
      { cwd: REPO_ROOT, stdio: ["ignore", "pipe", "pipe"] }
    );

    const report = JSON.parse(readFileSync(join(outDir, "jscpd-report.json"), "utf8"));
    const { clones, duplicatedLines, percentage } = report.statistics.total;

    console.log(`Duplication census (jscpd, min-lines=${MIN_LINES}, min-tokens=${MIN_TOKENS}, dirs=${SCAN_DIRS.join(",")}):`);
    console.log(`  clones: ${clones}`);
    console.log(`  duplicated lines: ${duplicatedLines} (${percentage.toFixed(2)}%)`);
    console.log(`${ROUTES ? "RATCHET_DUPLICATION_ROUTES_CLONES" : "RATCHET_DUPLICATION_CLONES"}=${clones}`);

    const fileExists = existsSync(BASELINE_FILE);
    let baseline = {};
    if (fileExists) {
      try {
        baseline = JSON.parse(readFileSync(BASELINE_FILE, "utf8"));
      } catch (e) {
        console.error(`duplication-census: ${BASELINE_FILE} is not valid JSON (${e.message}); restore it from git.`);
        process.exit(1);
      }
    }
    const base = baseline[KEY];
    if (process.argv.includes("--update-baseline")) {
      if ((!fileExists || typeof base !== "number") && !process.argv.includes("--init")) {
        console.error(
          `duplication-census: ${fileExists ? `no ${KEY} key in` : "no baseline file at"} ${BASELINE_FILE}; ` +
            "seeding is explicit: --update-baseline --init."
        );
        process.exit(1);
      }
      if (typeof base === "number" && clones > base) {
        console.error(`duplication-census: refusing to RAISE the ${KEY} baseline (${base} -> ${clones}).`);
        process.exit(1);
      }
      writeFileSync(BASELINE_FILE, JSON.stringify({ ...baseline, [KEY]: clones }, null, 2) + "\n");
      console.log(`duplication-census: ${KEY} baseline now ${clones}.`);
    } else if (process.argv.includes("--gate")) {
      if (typeof base !== "number") {
        console.error(`duplication-census: no ${KEY} baseline in ${BASELINE_FILE}; run with --update-baseline once.`);
        process.exit(1);
      }
      if (clones > base) {
        console.error(
          `duplication-census: ${KEY} clones went UP ${base} -> ${clones}. New repeated code matches existing code ` +
            `(${MIN_LINES}+ lines); extend the shared helper instead of pasting. Find it: ` +
            `npx jscpd ${SCAN_DIRS.join(" ")} --min-lines ${MIN_LINES} --min-tokens ${MIN_TOKENS} --reporters console`
        );
        process.exit(1);
      }
      console.log(`duplication-census: OK (${KEY} ${clones} <= baseline ${base}).`);
    }
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}

main();
