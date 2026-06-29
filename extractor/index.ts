// Deterministic extractor: repo commit -> SWE-Bench task. No LLM.
// Exported as functions for direct import by the CLI (no subprocess indirection).

import { execFileSync } from "node:child_process";
import { mkdirSync, cpSync, rmSync, existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { join, basename, dirname } from "node:path";
import { tmpdir } from "node:os";

import { parseBunTestOutput, parsePytestOutput, classifyFiles } from "./parsers.ts";
import { emitArtifacts } from "./artifacts.ts";
import type { ExtractionManifest, ExtractResult } from "./types.ts";

// Re-export everything consumers need
export { parseBunTestOutput, parsePytestOutput, classifyFiles } from "./parsers.ts";
export type { ExtractionManifest, ExtractResult } from "./types.ts";

// -- helpers --

function git(repo: string, ...args: string[]): string {
  // 64 MB maxBuffer: git diff/show output can be large for repos with binary assets.
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

/** Render the product-spec change as a readable, section-anchored diff for instruction.md.
 *  Uses git's markdown diff driver (so each hunk header names the enclosing `##`/`###` section) and
 *  whole-section context (-W), so the embedded diff carries enough of the change for a competent
 *  engineer to implement it. Mechanical (no LLM). For a non-Markdown spec file the driver simply
 *  has no effect and a plain section-context diff is produced. Returns "" when nothing changed. */
function formatSpecDiff(repo: string, base: string, commit: string, specFile: string): string {
  // The markdown driver is selected by a gitattribute; supply it via a throwaway attributes file so
  // the repo is never modified.
  const attrDir = mkdtempSync(join(tmpdir(), "aaiforge-attr-"));
  const attrFile = join(attrDir, "attributes");
  writeFileSync(attrFile, "*.md diff=markdown\n");
  try {
    return git(repo, "-c", `core.attributesfile=${attrFile}`,
      "diff", "--diff-algorithm=histogram", "-W", base, commit, "--", specFile);
  } finally {
    rmSync(dirname(attrFile), { recursive: true, force: true });
  }
}

/** Does `path` (file or directory) exist in the tree of `commit`? */
function existsAtCommit(repo: string, commit: string, path: string): boolean {
  try {
    git(repo, "cat-file", "-e", `${commit}:${path}`);
    return true;
  } catch {
    return false;
  }
}

// -- manifest --

/** The conventional defaults assumed when extraction.json is absent or a field is missing.
 *  These mirror the web-app template so a repo built from it works without an explicit manifest. */
export const DEFAULT_MANIFEST: ExtractionManifest = {
  runtime: "bun",
  boot_cmd: "PORT=${PORT} bun src/server.ts",
  health_path: "/api/health",
  spec_file: "mission-control/product_spec.md",
  test_tiers: { api: "tests/api", ui: "tests/ui", unit: "tests/unit" },
  install_cmd: "bun install",
  test_runner: "bun",
};

/** Load the manifest from the commit being extracted (best-effort).
 *  - absent extraction.json -> conventional defaults (warning).
 *  - present but invalid JSON -> throw (critical).
 *  - present + valid -> each missing/empty required field falls back to a default (warning). */
export function loadManifest(repo: string, commit: string): { cfg: ExtractionManifest; warnings: string[] } {
  const warnings: string[] = [];

  let raw: string;
  try {
    raw = git(repo, "show", `${commit}:extraction.json`);
  } catch {
    // extraction.json is absent at this commit -> fall back to conventions.
    warnings.push("no extraction.json found; assumed conventional defaults");
    return { cfg: { ...DEFAULT_MANIFEST, test_tiers: { ...DEFAULT_MANIFEST.test_tiers } }, warnings };
  }

  let parsed: Partial<ExtractionManifest>;
  try {
    parsed = JSON.parse(raw);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(`extraction.json is not valid JSON: ${msg}`);
  }

  const cfg: ExtractionManifest = {
    runtime: DEFAULT_MANIFEST.runtime,
    boot_cmd: DEFAULT_MANIFEST.boot_cmd,
    health_path: DEFAULT_MANIFEST.health_path,
    spec_file: DEFAULT_MANIFEST.spec_file,
    test_tiers: { ...DEFAULT_MANIFEST.test_tiers },
    install_cmd: DEFAULT_MANIFEST.install_cmd,
    test_runner: DEFAULT_MANIFEST.test_runner,
  };

  const stringFields = ["runtime", "boot_cmd", "health_path", "spec_file", "install_cmd", "test_runner"] as const;
  for (const f of stringFields) {
    const v = parsed[f];
    if (typeof v === "string" && v !== "") cfg[f] = v;
    else warnings.push(`extraction.json: missing "${f}"; assumed default "${cfg[f]}"`);
  }

  if (parsed.test_tiers && typeof parsed.test_tiers === "object") {
    for (const tier of ["api", "ui", "unit"] as const) {
      const v = parsed.test_tiers[tier];
      if (typeof v === "string" && v !== "") cfg.test_tiers[tier] = v;
      else warnings.push(`extraction.json: missing "test_tiers.${tier}"; assumed default "${cfg.test_tiers[tier]}"`);
    }
  } else {
    warnings.push(`extraction.json: missing "test_tiers"; assumed conventional defaults`);
  }

  return { cfg, warnings };
}

// -- worktree test runner --

/** Checkout the base commit in a worktree, inject new tests, run test runner, return parsed results. */
function runTestsInWorktree(
  repo: string, base: string, outDir: string,
  testPatch: string, apiDir: string, testRunner: string = "bun"
): Record<string, "PASSED" | "FAILED"> {
  const wt = join(outDir, "_wt");
  rmSync(wt, { recursive: true, force: true });
  git(repo, "worktree", "add", "--detach", "-f", wt, base);

  try {
    if (testPatch.trim()) execFileSync("git", ["-C", wt, "apply", "-"], { input: testPatch });
    if (existsSync(join(repo, "node_modules"))) cpSync(join(repo, "node_modules"), join(wt, "node_modules"), { recursive: true });
    let tap = "";
    try {
      // 64 MB maxBuffer: test output can be large with verbose reporters.
      if (testRunner === "pytest") {
        // pytest -v gives per-test PASSED/FAILED lines parseable by parsePytestOutput.
        // -q would suppress per-test lines; use -v for explicit status.
        tap = execFileSync("python", ["-m", "pytest", "-v", apiDir], { cwd: wt, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      } else {
        // default bun test runner preserves existing behavior
        tap = execFileSync("bun", ["test", apiDir], { cwd: wt, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      }
    } catch (e: unknown) {
      if (e instanceof Error && "stdout" in e && "stderr" in e) {
        const ce = e as Error & { stdout: string; stderr: string };
        tap = (ce.stdout || "") + (ce.stderr || "");
      }
    }
    if (testRunner === "pytest") {
      return parsePytestOutput(tap);
    }
    return parseBunTestOutput(tap);
  } finally {
    git(repo, "worktree", "remove", "--force", wt);
  }
}

// -- main extract --

export function extract(repo: string, commit: string, outDir: string, taskName: string, baseRef?: string): ExtractResult {
  // Load the manifest first so a malformed extraction.json aborts (throws) before any mkdir/write.
  const { cfg, warnings } = loadManifest(repo, commit);
  const repoName = basename(repo);
  // base defaults to the commit's parent; an explicit baseRef folds every change in baseRef..commit
  // into one task (so several consecutive commits can become a single task).
  const base = git(repo, "rev-parse", baseRef ?? `${commit}^`).trim();
  const subject = git(repo, "log", "-1", "--format=%s", commit).trim();
  const specFile = cfg.spec_file;
  const apiTier = cfg.test_tiers.api ?? DEFAULT_MANIFEST.test_tiers.api!;

  // Declared-path check: warn if the spec file or graded API dir is absent at the commit.
  if (!existsAtCommit(repo, commit, specFile)) warnings.push(`spec file "${specFile}" does not exist at the commit`);
  if (!existsAtCommit(repo, commit, apiTier)) warnings.push(`API test dir "${apiTier}" does not exist at the commit`);

  // classify
  const nameStatus = git(repo, "diff", "--name-status", base, commit).trim().split("\n").filter(Boolean)
    .map(l => { const [st, ...p] = l.split("\t"); return { st, path: p.join("\t") }; });
  const { apiDir, srcPaths, changedTests } = classifyFiles(nameStatus, cfg);

  const diff = (...paths: string[]) => git(repo, "diff", base, commit, "--", ...paths);
  // The spec change is embedded in instruction.md as a readable, section-anchored diff (not applied
  // via a spec.patch); see formatSpecDiff.
  const specDiff = formatSpecDiff(repo, base, commit, specFile);
  const goldPatch = srcPaths.length ? diff(...srcPaths) : "";
  // Only the API tier is graded, so the held-out test patch covers the API tier alone.
  const testPatch = diff(apiDir);

  const specChanged = specDiff.trim() !== "";
  const codeChanged = goldPatch.trim() !== "";
  const apiTestsChanged = changedTests.length;
  if (!specChanged) warnings.push("commit does not change the product spec (instruction.md may be misleading)");
  if (!codeChanged) warnings.push("commit has no implementation change (the gold patch is empty)");
  if (apiTestsChanged === 0) warnings.push("commit changes no API tests (no held-out verifier was added)");

  // red->green: run the API tier at base (with the new tests injected) and observe results.
  mkdirSync(outDir, { recursive: true });
  const testRunner = cfg.test_runner ?? (cfg.runtime === "python" ? "pytest" : "bun");
  const apiResults = runTestsInWorktree(repo, base, outDir, testPatch, apiDir, testRunner);

  const FAIL_TO_PASS = Object.entries(apiResults).filter(([, s]) => s === "FAILED").map(([n]) => n);
  const PASS_TO_PASS = Object.entries(apiResults).filter(([, s]) => s === "PASSED").map(([n]) => n);

  if (FAIL_TO_PASS.length === 0) warnings.push("no API test goes from failing to passing (no reward signal; not gradeable as-is)");

  // emit task artifacts
  emitArtifacts({
    outDir,
    repo: { repoName, taskName, repoPath: repo, base, commit, gitShow: (ref: string) => git(repo, "show", ref) },
    patches: { specDiff, goldPatch, testPatch },
    tests: { apiDir, FAIL_TO_PASS, PASS_TO_PASS, changedTests },
    config: { specFile, installCmd: cfg.install_cmd, runtime: cfg.runtime, testRunner },
  });

  // Create the bare repo tarball (after emitArtifacts since it creates environment/)
  // Use a unique temp dir to avoid race conditions with fixed /tmp paths
  const tmpDir = mkdtempSync(join(tmpdir(), `${repoName}-`));
  const tmpBare = join(tmpDir, `${repoName}.git`);
  execFileSync("git", ["clone", "--bare", "-q", repo, tmpBare]);
  // Anti-leak: a bare clone carries every ref, including the commit being extracted (whose tree
  // is the gold solution). Reduce the env to base + its ancestors only — point a single ref at
  // base, delete the rest, and prune — so the gold (feature) commit is not shippable/readable.
  execFileSync("git", ["-C", tmpBare, "branch", "-f", "base", base]);
  execFileSync("git", ["-C", tmpBare, "symbolic-ref", "HEAD", "refs/heads/base"]);
  const otherRefs = execFileSync("git", ["-C", tmpBare, "for-each-ref", "--format=%(refname)"], { encoding: "utf8" })
    .split("\n").filter(Boolean).filter(r => r !== "refs/heads/base");
  if (otherRefs.length) {
    execFileSync("git", ["-C", tmpBare, "update-ref", "--stdin"], { input: otherRefs.map(r => `delete ${r}\n`).join("") });
  }
  execFileSync("git", ["-C", tmpBare, "reflog", "expire", "--all", "--expire=now"]);
  execFileSync("git", ["-C", tmpBare, "gc", "--prune=now", "--quiet"]);
  execFileSync("tar", ["--zstd", "-cf", join(outDir, "environment", `${repoName}.git.tar.zst`), "-C", tmpDir, `${repoName}.git`]);
  rmSync(tmpDir, { recursive: true, force: true });

  return { base, subject, FAIL_TO_PASS, PASS_TO_PASS, outDir, warnings, specChanged, codeChanged, apiTestsChanged };
}
