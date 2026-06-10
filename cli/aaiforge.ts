#!/usr/bin/env bun
// Thin CLI. Two modes: `create` (scaffold from a template) and `extract` (repo commit -> SWE-Bench task).
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, basename, dirname, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [cmd, ...rest] = process.argv.slice(2);

function create() {
  const [kind, name, dest] = rest;
  if (kind !== "web-app" || !name) { console.error("usage: aaiforge create web-app <name> [dest]"); process.exit(2); }
  const tpl = join(ROOT, "templates", kind);
  const target = resolve(dest || process.cwd(), name);
  if (existsSync(target)) { console.error(`target exists: ${target}`); process.exit(1); }
  cpSync(tpl, target, { recursive: true });
  const pkgPath = join(target, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8")); pkg.name = name;
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
  execFileSync("git", ["init", "-q"], { cwd: target });
  console.log(`scaffolded ${kind} -> ${target}`);
  console.log(`next: cd ${target} && bun install && bun run verify:repo`);
}

function extract() {
  const [repo, commit] = rest;
  if (!repo || !commit) { console.error("usage: aaiforge extract <repo> <commit>"); process.exit(2); }
  const out = join(ROOT, "out", `${basename(resolve(repo))}-${commit.slice(0, 7)}`);
  execFileSync("node", [join(ROOT, "extractor", "extract.mjs"), resolve(repo), commit, out], { stdio: "inherit" });
  console.log(`task -> ${out}`);
}

if (cmd === "create") create();
else if (cmd === "extract") extract();
else { console.error("usage: aaiforge <create|extract> ..."); process.exit(2); }
