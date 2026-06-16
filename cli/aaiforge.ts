#!/usr/bin/env bun
// aaiforge CLI -- two modes: create, generate.
// All logic is TypeScript, imported directly (no subprocess indirection).

import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, basename, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { extract } from "../extractor/index.ts";

// Bun extension: directory of the current file
const ROOT = resolve(import.meta.dir, "..");
const [cmd, ...rest] = process.argv.slice(2);

// -- help --

const USAGE = `aaiforge — scaffold product repos and generate SWE-Bench tasks from commits.

Usage:
  aaiforge create web-app <name> [dest]                          Scaffold a new product repo.
  aaiforge generate [--name <name>] [--repo <path>]              Generate a SWE-Bench task from a commit or range.
                    [--commit <ref>] [--base <ref>] [--out <dir>]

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

// -- generate --

/** Generate a SWE-Bench task from a commit in a product repo.
 *  Critical checks run first (exit 1, nothing written); warnings still produce the task (exit 0). */
function doGenerate() {
  let values: { name?: string; repo?: string; commit?: string; base?: string; out?: string };
  try {
    ({ values } = parseArgs({
      args: rest,
      options: {
        name: { type: "string" },
        repo: { type: "string" },
        commit: { type: "string" },
        base: { type: "string" },
        out: { type: "string" },
      },
      allowPositionals: false,
    }));
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`usage error: ${msg}\n\n${USAGE}`);
    process.exit(2);
  }

  // (1) repo must exist.
  const repo = resolve(values.repo ?? process.cwd());
  if (!existsSync(repo)) { console.error(`repo path does not exist: ${repo}`); process.exit(1); }

  // (2) commit must resolve (also catches "not a git repo").
  let sha: string;
  try {
    sha = execFileSync("git", ["-C", repo, "rev-parse", values.commit ?? "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    console.error(`cannot resolve commit "${values.commit ?? "HEAD"}" in ${repo} (not a git repository or bad ref)`);
    process.exit(1);
  }

  // (3) base to diff from: explicit --base, or default to the commit's parent.
  let base: string | undefined;
  if (values.base !== undefined) {
    try {
      base = execFileSync("git", ["-C", repo, "rev-parse", values.base], { encoding: "utf8" }).trim();
    } catch {
      console.error(`cannot resolve base "${values.base}" in ${repo} (bad ref)`);
      process.exit(1);
    }
    if (base === sha) {
      console.error(`base ${base.slice(0, 7)} equals commit ${sha.slice(0, 7)} (nothing to diff against)`);
      process.exit(1);
    }
    // base must be a proper ancestor of the commit (commit reachable from base).
    try {
      execFileSync("git", ["-C", repo, "merge-base", "--is-ancestor", base, sha], { stdio: ["ignore", "ignore", "ignore"] });
    } catch {
      console.error(`base ${base.slice(0, 7)} is not an ancestor of commit ${sha.slice(0, 7)} (nothing linear to diff)`);
      process.exit(1);
    }
  } else {
    try {
      execFileSync("git", ["-C", repo, "rev-parse", `${sha}^`], { encoding: "utf8", stdio: ["ignore", "ignore", "ignore"] });
    } catch {
      console.error(`commit ${sha.slice(0, 7)} has no parent commit (nothing to diff against); pass --base to diff from an earlier commit`);
      process.exit(1);
    }
  }

  // (4) task name: explicit or derived; validate charset.
  const name = values.name ?? `${basename(repo)}-${sha.slice(0, 7)}`;
  if (!/^[A-Za-z0-9_-]+$/.test(name)) {
    console.error(`invalid name: "${name}" (must match /^[A-Za-z0-9_-]+$/)`);
    process.exit(2);
  }

  // (5) output directory: explicit or default to <repo>/out/<name>.
  const out = values.out ? resolve(values.out) : join(repo, "out", name);

  // (6) generate; a thrown error (e.g. malformed manifest) is critical -> exit 1, nothing usable written.
  try {
    const result = extract(repo, sha, out, name, base);
    console.log(`task -> ${out}`);
    console.log(`spec changed:     ${result.specChanged ? "yes" : "no"}`);
    console.log(`code changed:     ${result.codeChanged ? "yes" : "no"}`);
    console.log(`API tests changed: ${result.apiTestsChanged}`);
    console.log(`FAIL_TO_PASS: ${result.FAIL_TO_PASS.length}  PASS_TO_PASS: ${result.PASS_TO_PASS.length}`);
    if (result.warnings.length) {
      console.log(`warnings:`);
      for (const w of result.warnings) console.log(`  - ${w}`);
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`generate failed: ${msg}`);
    process.exit(1);
  }
}

// -- dispatch --

if (cmd === "--help" || cmd === "-h") { console.log(USAGE); process.exit(0); }
else if (cmd === "create") doCreate();
else if (cmd === "generate") doGenerate();
else { console.error("usage: aaiforge <create|generate> ..."); process.exit(2); }
