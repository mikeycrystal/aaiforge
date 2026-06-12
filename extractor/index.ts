// Deterministic extractor: repo commit -> SWE-Bench task. No LLM.
// Exported as functions for direct import by the CLI (no subprocess indirection).

import { execFileSync } from "node:child_process";
import { mkdirSync, cpSync, rmSync, existsSync, mkdtempSync } from "node:fs";
import { join, basename } from "node:path";
import { tmpdir } from "node:os";

import { parseBunTestOutput, classifyFiles } from "./parsers.ts";
import { emitArtifacts } from "./artifacts.ts";
import type { ExtractionManifest, ExtractResult } from "./types.ts";

// Re-export everything consumers need
export { parseBunTestOutput, classifyFiles } from "./parsers.ts";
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
  const { apiDir, srcPaths, changedTests } = classifyFiles(nameStatus, cfg);

  const diff = (...paths: string[]) => git(repo, "diff", base, commit, "--", ...paths);
  const specPatch = diff(specFile);
  const goldPatch = srcPaths.length ? diff(...srcPaths) : "";
  // Only the API tier is graded, so the held-out test patch covers the API tier alone.
  const testPatch = diff(apiDir);

  // red->green: run the API tier at base (with the new tests injected) and observe results.
  mkdirSync(outDir, { recursive: true });
  const apiResults = runTestsInWorktree(repo, base, outDir, testPatch, apiDir);

  const FAIL_TO_PASS = Object.entries(apiResults).filter(([, s]) => s === "FAILED").map(([n]) => n);
  const PASS_TO_PASS = Object.entries(apiResults).filter(([, s]) => s === "PASSED").map(([n]) => n);

  // emit task artifacts
  emitArtifacts({
    outDir,
    repo: { repoName, repoPath: repo, base, commit, gitShow: (ref: string) => git(repo, "show", ref) },
    patches: { specPatch, goldPatch, testPatch },
    tests: { apiDir, FAIL_TO_PASS, PASS_TO_PASS, changedTests },
    config: { specFile, installCmd: cfg.install_cmd },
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

  return { base, subject, FAIL_TO_PASS, PASS_TO_PASS, outDir };
}
