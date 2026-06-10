// Deterministic extractor: repo commit -> SWE-Bench task. No LLM.
// Exported as functions for direct import by the CLI (no subprocess indirection).

import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync, cpSync, rmSync, existsSync, mkdtempSync } from "node:fs";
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
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

// -- main extract --

export function extract(repo: string, commit: string, outDir: string): ExtractResult {
  const cfg: ExtractionManifest = JSON.parse(readFileSync(join(repo, "extraction.json"), "utf8"));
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

  // -- red->green: run bun test at base (with new tests injected) --
  mkdirSync(outDir, { recursive: true });
  const wt = join(outDir, "_wt");
  rmSync(wt, { recursive: true, force: true });
  git(repo, "worktree", "add", "--detach", "-f", wt, base);

  let apiResults: Record<string, "PASSED" | "FAILED"> = {};
  try {
    if (testPatch.trim()) execFileSync("git", ["-C", wt, "apply", "-"], { input: testPatch });
    if (existsSync(join(repo, "node_modules"))) cpSync(join(repo, "node_modules"), join(wt, "node_modules"), { recursive: true });
    let tap = "";
    try { tap = execFileSync("bun", ["test", apiDir], { cwd: wt, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }); }
    catch (e: unknown) {
      if (e instanceof Error && "stdout" in e && "stderr" in e) {
        const ce = e as Error & { stdout: string; stderr: string };
        tap = (ce.stdout || "") + (ce.stderr || "");
      }
    }
    apiResults = parseBunTestOutput(tap);
  } finally {
    git(repo, "worktree", "remove", "--force", wt);
  }

  const api_f2p = Object.entries(apiResults).filter(([, s]) => s === "FAILED").map(([n]) => n);
  const api_p2p = Object.entries(apiResults).filter(([, s]) => s === "PASSED").map(([n]) => n);

  // UI tier: derive from the diff (chromium can't run locally)
  // Use safe git invocation to list browser test files
  const uiBrowserFiles = changedTests.filter(x => x.path.startsWith(uiDir + "/") && x.path.endsWith(".browser.test.ts"));
  const ui_f2p = uiBrowserFiles.filter(x => x.st === "A")
    .flatMap(x => parseTestNames(git(repo, "show", `${commit}:${x.path}`)));

  let headUiBrowser: string[] = [];
  try {
    const lsOutput = git(repo, "ls-tree", "--name-only", `${base}:${uiDir}`);
    headUiBrowser = lsOutput.trim().split("\n").filter(f => f.endsWith(".browser.test.ts"));
  } catch {
    // No UI dir at base commit -- no existing browser tests
  }
  const ui_p2p = headUiBrowser.flatMap(f => {
    try { return parseTestNames(git(repo, "show", `${base}:${uiDir}/${f}`)); } catch { return []; }
  });

  const FAIL_TO_PASS = [...api_f2p, ...ui_f2p];
  const PASS_TO_PASS = [...api_p2p, ...ui_p2p];

  // -- emit task artifacts --
  // emitArtifacts creates the output directory structure (environment/, tests/, solution/)
  emitArtifacts({
    outDir,
    repo: { repoName, base, commit, gitShow: (ref: string) => git(repo, "show", ref) },
    patches: { specPatch, goldPatch, testPatch },
    tests: { apiDir, uiDir, FAIL_TO_PASS, PASS_TO_PASS, changedTests },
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
