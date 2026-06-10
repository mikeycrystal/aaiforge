#!/usr/bin/env bun
// aaiforge CLI -- three modes: create, extract, verify.
// All logic is TypeScript, imported directly (no subprocess indirection).

import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, basename, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { extract } from "../extractor/index.ts";
import { walkDir } from "../lib/fs.ts";
import type { ExtractionManifest } from "../extractor/types.ts";

// Bun extension: directory of the current file
const ROOT = resolve(import.meta.dir, "..");
const [cmd, ...rest] = process.argv.slice(2);

// -- help --

const USAGE = `aaiforge — scaffold product repos and extract SWE-Bench tasks from commits.

Usage:
  aaiforge create web-app <name> [dest]   Scaffold a new product repo.
  aaiforge extract <repo> <commit>        Extract a SWE-Bench task from a commit.
  aaiforge verify [repo]                  Verify a repo follows extraction conventions.

Exit codes: 0=success, 1=runtime error, 2=usage error.
`;

// -- create --

/** Scaffold a new product repo from the web-app template. */
function doCreate() {
  const [kind, name, dest] = rest;
  if (kind !== "web-app" || !name) { console.error("usage: aaiforge create web-app <name> [dest]"); process.exit(2); }
  if (!/^[a-zA-Z0-9_-]+$/.test(name)) { console.error(`invalid name: "${name}" (must match /^[a-zA-Z0-9_-]+$/)`); process.exit(2); }
  const tpl = join(ROOT, "templates", kind);
  const target = resolve(dest || process.cwd(), name);
  if (existsSync(target)) { console.error(`target exists: ${target}`); process.exit(1); }
  // Exclude node_modules and .git from the copy by checking path segments.
  cpSync(tpl, target, { recursive: true, filter: (src) => {
    const segments = src.split("/");
    return !segments.includes("node_modules") && !segments.includes(".git");
  }});
  const pkgPath = join(target, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  pkg.name = name;
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
  execFileSync("git", ["init", "-q"], { cwd: target });
  console.log(`scaffolded ${kind} -> ${target}`);
  console.log(`next: cd ${target} && bun install && bun run verify:repo (runs all tests)`);
}

// -- extract --

/** Extract a SWE-Bench task from a commit in a product repo. */
function doExtract() {
  const [repo, commit] = rest;
  if (!repo || !commit) { console.error("usage: aaiforge extract <repo> <commit>"); process.exit(2); }
  const resolvedRepo = resolve(repo);
  // Validate repo path exists before calling extract()
  if (!existsSync(resolvedRepo)) { console.error(`repo path does not exist: ${resolvedRepo}`); process.exit(1); }
  // Limitation: outDir uses basename(repo), so two repos with the same directory name and same
  // commit prefix would collide. Acceptable for now since extract is typically run on one repo at a time.
  const out = join(ROOT, "out", `${basename(resolvedRepo)}-${commit.slice(0, 7)}`);
  try {
    const result = extract(resolvedRepo, commit, out);
    console.log(`task -> ${out}`);
    console.log(`FAIL_TO_PASS: ${result.FAIL_TO_PASS.length}  PASS_TO_PASS: ${result.PASS_TO_PASS.length}`);
    // Exit non-zero if no tests go red->green
    if (result.FAIL_TO_PASS.length === 0) {
      console.error("extraction failed: no tests go red->green (FAIL_TO_PASS is empty)");
      process.exit(1);
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`extract failed: ${msg}`);
    process.exit(1);
  }
}

// -- verify --

/** Verify that a product repo follows extraction conventions. */
function doVerify() {
  const repoArg = rest[0] || ".";
  const repo = resolve(repoArg);
  const errs: string[] = [];
  const manifestPath = join(repo, "extraction.json");
  if (!existsSync(manifestPath)) { console.error(`no extraction.json in ${repo}`); process.exit(1); }

  let cfg: ExtractionManifest;
  try {
    cfg = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`invalid extraction.json: ${msg}`);
    process.exit(1);
  }

  // Early check: test_tiers must be a present object before we inspect its fields.
  if (!cfg.test_tiers || typeof cfg.test_tiers !== "object") {
    errs.push("manifest: test_tiers is missing or not an object");
    console.error("verify FAILED:\n - " + errs.join("\n - "));
    process.exit(1);
  }

  const apiDir = cfg.test_tiers?.api;
  const uiDir = cfg.test_tiers?.ui;
  const unitDir = cfg.test_tiers?.unit;
  const specFile = cfg.spec_file;

  // (1) manifest validity
  for (const [k, p] of [["spec_file", specFile], ["test_tiers.api", apiDir],
    ["test_tiers.ui", uiDir], ["test_tiers.unit", unitDir]] as const) {
    if (p === undefined || p === "" || !existsSync(join(repo, p))) errs.push(`manifest: ${k} -> "${p}" missing`);
  }
  for (const k of ["boot_cmd", "health_path", "install_cmd"]) {
    const v = cfg[k as keyof ExtractionManifest];
    if (v === undefined || v === "") errs.push(`manifest: missing ${k}`);
  }

  // (2) no src/ imports in extraction-eligible tests (recurse into subdirs)
  for (const dir of [apiDir, uiDir].filter(Boolean)) {
    const abs = join(repo, dir!);
    if (!existsSync(abs)) continue;
    for (const f of walkDir(abs)) {
      if (dir === uiDir && !f.endsWith(".browser.test.ts")) continue;
      if (dir === apiDir && !f.endsWith(".test.ts")) continue;
      if (/from\s+["'][^"']*\/src\//.test(readFileSync(f, "utf8"))) {
        errs.push(`black-box: ${f.replace(repo + "/", "")} imports from src/`);
      }
    }
  }

  // (3) determinism in src/
  // Best-effort: catches common nondeterministic calls (Date.now, Math.random, crypto, performance.now)
  // but does not cover all nondeterministic APIs (e.g. fs.stat mtime, process.hrtime, os.uptime).
  const srcDir = join(repo, "src");
  const banned = [
    /\bDate\.now\s*\(/,
    /\bMath\.random\s*\(/,
    /new Date\s*\(\s*\)/,
    /\bcrypto\.randomUUID\s*\(/,
    /\bcrypto\.getRandomValues\s*\(/,
    /\bperformance\.now\s*\(/,
  ];
  if (existsSync(srcDir)) {
    for (const p of walkDir(srcDir)) {
      if (!p.endsWith(".ts") && !p.endsWith(".tsx")) continue;
      const src = readFileSync(p, "utf8");
      for (const re of banned) {
        if (re.test(src)) errs.push(`determinism: ${p.replace(repo + "/", "")} uses ${re}`);
      }
    }
  }

  // (4) commit-shape: feat/fix touching src must also touch an api or ui test
  // Only run if repo is a standalone git repo (has its own .git)
  if (existsSync(join(repo, ".git"))) {
    try {
      const subj = execFileSync("git", ["-C", repo, "log", "-1", "--format=%s", "HEAD"], { encoding: "utf8" }).trim();
      if (/^(feat|fix)(\(|!|:)/i.test(subj)) {
        const ns = execFileSync("git", ["-C", repo, "diff", "--name-only", "HEAD~1", "HEAD"], { encoding: "utf8" })
          .trim().split("\n").filter(Boolean);
        const touchesSrc = ns.some(f => f.startsWith("src/"));
        const touchesTest = ns.some(f =>
          (apiDir && f.startsWith(apiDir + "/")) || (uiDir && f.startsWith(uiDir + "/")));
        if (touchesSrc && !touchesTest) {
          errs.push(`commit-shape: feat/fix changes src/ but adds no api or ui test`);
        }
      }
    } catch {
      // first commit or shallow clone -- skip commit-shape check
    }
  }

  // Limitation: verify exits 1 for both precondition failures (missing extraction.json, invalid JSON)
  // and convention violations. A separate exit code (e.g. 3) for violations could distinguish the two,
  // but isn't worth the churn right now.
  if (errs.length) {
    console.error("verify FAILED:\n - " + errs.join("\n - "));
    process.exit(1);
  }
  console.log("verify OK");
}

// -- dispatch --

if (cmd === "--help" || cmd === "-h") { console.log(USAGE); process.exit(0); }
else if (cmd === "create") doCreate();
else if (cmd === "extract") doExtract();
else if (cmd === "verify") doVerify();
else { console.error("usage: aaiforge <create|extract|verify> ..."); process.exit(2); }
