#!/usr/bin/env bun
// Thin CLI. Three modes:
//   create  — scaffold a convention-following product repo from a template
//   extract — deterministically turn one product-repo commit into a SWE-Bench task
//   verify  — check that a product repo conforms to the conventions

import { cpSync, existsSync, readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, basename, dirname, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [cmd, ...rest] = process.argv.slice(2);

// ────────────────────────────── create ──────────────────────────────

function create() {
  const [kind, name, dest] = rest;
  if (kind !== "web-app" || !name) { console.error("usage: aaiforge create web-app <name> [dest]"); process.exit(2); }
  const tpl = join(ROOT, "templates", kind);
  const target = resolve(dest || process.cwd(), name);
  if (existsSync(target)) { console.error(`target exists: ${target}`); process.exit(1); }
  cpSync(tpl, target, { recursive: true, filter: (src) => !src.includes("node_modules") && !src.includes(".git") });
  const pkgPath = join(target, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  pkg.name = name;
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
  execFileSync("git", ["init", "-q"], { cwd: target });
  console.log(`scaffolded ${kind} -> ${target}`);
  console.log(`next: cd ${target} && bun install && bun run verify:repo`);
}

// ────────────────────────────── extract ──────────────────────────────

function extract() {
  const [repo, commit] = rest;
  if (!repo || !commit) { console.error("usage: aaiforge extract <repo> <commit>"); process.exit(2); }
  const out = join(ROOT, "out", `${basename(resolve(repo))}-${commit.slice(0, 7)}`);
  execFileSync("node", [join(ROOT, "extractor", "extract.mjs"), resolve(repo), commit, out], { stdio: "inherit" });
  console.log(`task -> ${out}`);
}

// ────────────────────────────── verify ──────────────────────────────

function verify() {
  const repoArg = rest[0] || ".";
  const repo = resolve(repoArg);
  const errs: string[] = [];
  const manifestPath = join(repo, "extraction.json");
  if (!existsSync(manifestPath)) { console.error(`no extraction.json in ${repo}`); process.exit(1); }
  const cfg = JSON.parse(readFileSync(manifestPath, "utf8"));
  const ctDir = cfg.test_tiers?.contract;
  const uiDir = cfg.test_tiers?.ui;
  const unitDir = cfg.test_tiers?.unit;
  const specFile = cfg.spec_file;

  // (1) manifest validity: declared paths exist, required fields present
  for (const [k, p] of [["spec_file", specFile], ["test_tiers.contract", ctDir],
    ["test_tiers.ui", uiDir], ["test_tiers.unit", unitDir]] as const) {
    if (!p || !existsSync(join(repo, p))) errs.push(`manifest: ${k} -> "${p}" missing`);
  }
  for (const k of ["boot_cmd", "health_path", "install_cmd"]) {
    if (!cfg[k]) errs.push(`manifest: missing ${k}`);
  }

  // (2) no src/ imports in extraction-eligible tests (contract + browser)
  const targets: string[] = [];
  const ctAbs = join(repo, ctDir || "");
  const uiAbs = join(repo, uiDir || "");
  if (ctDir && existsSync(ctAbs)) {
    for (const f of readdirSync(ctAbs)) if (f.endsWith(".ts")) targets.push(join(ctAbs, f));
  }
  if (uiDir && existsSync(uiAbs)) {
    for (const f of readdirSync(uiAbs)) if (f.endsWith(".browser.test.ts")) targets.push(join(uiAbs, f));
  }
  for (const f of targets) {
    if (/from\s+["'][^"']*\/src\//.test(readFileSync(f, "utf8"))) {
      errs.push(`black-box: ${f.replace(repo + "/", "")} imports from src/ (extraction-eligible tests must not)`);
    }
  }

  // (3) determinism in src/
  const srcDir = join(repo, "src");
  const banned = [/\bDate\.now\s*\(/, /\bMath\.random\s*\(/, /new Date\s*\(\s*\)/];
  function walkSrc(dir: string) {
    for (const e of readdirSync(dir)) {
      const p = join(dir, e);
      if (statSync(p).isDirectory()) { walkSrc(p); continue; }
      if (!p.endsWith(".ts")) continue;
      const src = readFileSync(p, "utf8");
      for (const re of banned) {
        if (re.test(src)) errs.push(`determinism: ${p.replace(repo + "/", "")} uses ${re}`);
      }
    }
  }
  if (existsSync(srcDir)) walkSrc(srcDir);

  // (4) commit-shape: feat/fix touching src must add/change a contract OR ui test
  try {
    const subj = execFileSync("git", ["-C", repo, "log", "-1", "--format=%s", "HEAD"], { encoding: "utf8" }).trim();
    if (/^(feat|fix)(\(|!|:)/i.test(subj)) {
      const ns = execFileSync("git", ["-C", repo, "diff", "--name-only", "HEAD~1", "HEAD"], { encoding: "utf8" })
        .trim().split("\n").filter(Boolean);
      const touchesSrc = ns.some(f => f.startsWith("src/"));
      const touchesTest = ns.some(f =>
        (ctDir && f.startsWith(ctDir + "/")) || (uiDir && f.startsWith(uiDir + "/")));
      if (touchesSrc && !touchesTest) {
        errs.push(`commit-shape: feat/fix changes src/ but adds no ${ctDir}/ or ${uiDir}/ test`);
      }
    }
  } catch { /* first commit / shallow — skip */ }

  if (errs.length) {
    console.error("verify FAILED:\n - " + errs.join("\n - "));
    process.exit(1);
  }
  console.log("verify OK");
}

// ────────────────────────────── dispatch ──────────────────────────────

if (cmd === "create") create();
else if (cmd === "extract") extract();
else if (cmd === "verify") verify();
else { console.error("usage: aaiforge <create|extract|verify> ..."); process.exit(2); }
