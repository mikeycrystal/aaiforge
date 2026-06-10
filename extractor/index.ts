// Deterministic extractor: repo commit -> SWE-Bench task. No LLM.
// Exported as functions for direct import by the CLI (no subprocess indirection).

import { execFileSync } from "node:child_process";
import { mkdirSync, cpSync, rmSync, existsSync, mkdtempSync } from "node:fs";
import { join, basename } from "node:path";
import { tmpdir } from "node:os";

import { parseBunTestOutput, parseTestNames, classifyFiles } from "./parsers.ts";
import { emitArtifacts } from "./artifacts.ts";
import type { ExtractionManifest, ExtractResult } from "./types.ts";

// Re-export everything consumers need
export { parseBunTestOutput, parseTestNames, classifyFiles } from "./parsers.ts";
export type { ExtractionManifest, ExtractResult } from "./types.ts";

// -- helpers --

function git(repo: string, ...args: string[]): string {
  // 64 MB maxBuffer: git diff/show output can be large for repos with binary assets.
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

// -- worktree test runner --

/** Checkout the base commit in a worktree, inject new tests, run bun test, return parsed results. */
function runTestsInWorktree(
  repo: string, base: string, outDir: string,
  testPatch: string, apiDir: string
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
      tap = execFileSync("bun", ["test", apiDir], { cwd: wt, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    } catch (e: unknown) {
      if (e instanceof Error && "stdout" in e && "stderr" in e) {
        const ce = e as Error & { stdout: string; stderr: string };
        tap = (ce.stdout || "") + (ce.stderr || "");
      }
    }
    return parseBunTestOutput(tap);
  } finally {
    git(repo, "worktree", "remove", "--force", wt);
  }
}

// -- UI results derivation --

/** Derive UI browser test pass/fail lists from the diff (chromium can't run locally). */
function deriveUiResults(
  repo: string, commit: string, base: string, uiDir: string,
  changedTests: Array<{ st: string; path: string }>
): { ui_f2p: string[]; ui_p2p: string[] } {
  const uiBrowserFiles = changedTests.filter(x => x.path.startsWith(uiDir + "/") && x.path.endsWith(".browser.test.ts"));
  const ui_f2p = uiBrowserFiles.filter(x => x.st === "A")
    .flatMap(x => parseTestNames(git(repo, "show", `${commit}:${x.path}`)));

  let headUiBrowser: string[] = [];
  try {
    const lsOutput = git(repo, "ls-tree", "-r", "--name-only", `${base}:${uiDir}`);
    headUiBrowser = lsOutput.trim().split("\n").filter(f => f.endsWith(".browser.test.ts"));
  } catch {
    // No UI dir at base commit -- no existing browser tests
  }
  const ui_p2p = headUiBrowser.flatMap(f => {
    try { return parseTestNames(git(repo, "show", `${base}:${uiDir}/${f}`)); } catch { return []; }
  });

  return { ui_f2p, ui_p2p };
}

// -- main extract --

export function extract(repo: string, commit: string, outDir: string): ExtractResult {
  // Read extraction.json from the commit being extracted (not from the working tree).
  const cfg: ExtractionManifest = JSON.parse(git(repo, "show", `${commit}:extraction.json`));
  const repoName = basename(repo);
  const base = git(repo, "rev-parse", `${commit}^`).trim();
  const subject = git(repo, "log", "-1", "--format=%s", commit).trim();
  const specFile = cfg.spec_file;

  // classify
  const nameStatus = git(repo, "diff", "--name-status", base, commit).trim().split("\n").filter(Boolean)
    .map(l => { const [st, ...p] = l.split("\t"); return { st, path: p.join("\t") }; });
  const { apiDir, uiDir, srcPaths, changedTests } = classifyFiles(nameStatus, cfg);

  const diff = (...paths: string[]) => git(repo, "diff", base, commit, "--", ...paths);
  const specPatch = diff(specFile);
  const goldPatch = srcPaths.length ? diff(...srcPaths) : "";
  const testPatch = diff(apiDir, uiDir);

  // red->green: run bun test at base (with new tests injected)
  mkdirSync(outDir, { recursive: true });
  const apiResults = runTestsInWorktree(repo, base, outDir, testPatch, apiDir);

  const api_f2p = Object.entries(apiResults).filter(([, s]) => s === "FAILED").map(([n]) => n);
  const api_p2p = Object.entries(apiResults).filter(([, s]) => s === "PASSED").map(([n]) => n);

  // UI tier: derive from the diff (chromium can't run locally)
  const { ui_f2p, ui_p2p } = deriveUiResults(repo, commit, base, uiDir, changedTests);

  // Determine if browser tests exist: either changed tests include .browser.test.ts files,
  // or the base commit's uiDir tree contains .browser.test.ts files.
  const changedHasBrowser = changedTests.some(x => x.path.endsWith(".browser.test.ts"));
  let baseHasBrowser = false;
  try {
    const lsOutput = git(repo, "ls-tree", "-r", "--name-only", `${base}:${uiDir}`);
    baseHasBrowser = lsOutput.trim().split("\n").some(f => f.endsWith(".browser.test.ts"));
  } catch {
    // No UI dir at base commit
  }
  const hasBrowserTests = changedHasBrowser || baseHasBrowser;

  const FAIL_TO_PASS = [...api_f2p, ...ui_f2p];
  const PASS_TO_PASS = [...api_p2p, ...ui_p2p];

  // emit task artifacts
  emitArtifacts({
    outDir,
    repo: { repoName, repoPath: repo, base, commit, gitShow: (ref: string) => git(repo, "show", ref) },
    patches: { specPatch, goldPatch, testPatch },
    tests: { apiDir, uiDir, FAIL_TO_PASS, PASS_TO_PASS, changedTests, hasBrowserTests },
    config: { specFile, bootCmd: cfg.boot_cmd, installCmd: cfg.install_cmd },
  });

  // Create the bare repo tarball (after emitArtifacts since it creates environment/)
  // Use a unique temp dir to avoid race conditions with fixed /tmp paths
  const tmpDir = mkdtempSync(join(tmpdir(), `${repoName}-`));
  const tmpBare = join(tmpDir, `${repoName}.git`);
  execFileSync("git", ["clone", "--bare", "-q", repo, tmpBare]);
  execFileSync("tar", ["--zstd", "-cf", join(outDir, "environment", `${repoName}.git.tar.zst`), "-C", tmpDir, `${repoName}.git`]);
  rmSync(tmpDir, { recursive: true, force: true });

  return { base, subject, FAIL_TO_PASS, PASS_TO_PASS, outDir };
}
