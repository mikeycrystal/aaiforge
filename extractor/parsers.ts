// Parsers for bun test output and test source files.

import type { ExtractionManifest } from "./types.ts";

/** Parse bun test output for (pass)/(fail) lines -> {name: "PASSED"|"FAILED"} */
// KEEP IN SYNC: the regex below is duplicated in grade-template.ts (the emitted grading script).
export function parseBunTestOutput(output: string): Record<string, "PASSED" | "FAILED"> {
  const r: Record<string, "PASSED" | "FAILED"> = {};
  for (const m of output.matchAll(/^\((pass|fail)\)\s+(.+?)(?:\s+\[[\d.]+\s*m?s\])?$/gm)) {
    const name = m[2].trim();
    if (!(name in r)) r[name] = m[1] === "pass" ? "PASSED" : "FAILED";
  }
  return r;
}

/** Classify changed files by role using extraction.json config.
 *  Returns apiDir, uiDir, srcPaths, and changedTests. */
export function classifyFiles(
  nameStatus: Array<{ st: string; path: string }>,
  cfg: Pick<ExtractionManifest, "spec_file" | "test_tiers">
) {
  const apiDir = cfg.test_tiers.api ?? "tests/api";
  const uiDir = cfg.test_tiers.ui ?? "tests/ui";
  const unitDir = cfg.test_tiers.unit ?? "tests/unit";
  // Only the API tier is extraction-eligible (black-box HTTP, runnable deterministically).
  // The UI tier (happy-dom *.ui.test.ts imports client internals; *.browser.test.ts needs a
  // real browser we can't run at extract time) is repo-local — never graded, never in the gold
  // patch — exactly like the unit tier.
  const isEligibleTest = (f: string) => f.startsWith(apiDir + "/");
  const isSpec = (f: string) => f === cfg.spec_file;
  const isRepoLocalTest = (f: string) => f.startsWith(unitDir + "/") || f.startsWith(uiDir + "/");
  // Exclude known meta/config files from being classified as implementation srcPaths
  const isMetaOrConfig = (f: string) => {
    if (f === "extraction.json" || f === "bun.lock" || f === ".gitignore") return true;
    if (f === "package.json" || f === "tsconfig.json") return true;
    if (f.endsWith(".md") && !f.startsWith("src/")) return true;
    // Only exclude root-level .json files outside src/
    if (!f.includes("/") && f.endsWith(".json")) return true;
    return false;
  };

  return {
    apiDir, uiDir,
    srcPaths: nameStatus.map(x => x.path).filter(f =>
      !isEligibleTest(f) && !isSpec(f) && !isRepoLocalTest(f) && !isMetaOrConfig(f)),
    changedTests: nameStatus.filter(x => isEligibleTest(x.path) && x.st !== "D"),
  };
}
