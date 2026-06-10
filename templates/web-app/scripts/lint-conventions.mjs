import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
const errs = [];
const cfg = JSON.parse(readFileSync("extraction.json", "utf8"));
const ctDir = cfg.test_tiers.contract, unitDir = cfg.test_tiers.unit, uiDir = cfg.test_tiers.ui;
const specFile = cfg.spec_file, backendContract = cfg.contracts.backend;

// (a) manifest validity
for (const [k, p] of [["spec_file", specFile], ["contracts.backend", backendContract],
  ["test_tiers.contract", ctDir], ["test_tiers.ui", uiDir], ["test_tiers.unit", unitDir]])
  if (!p || !existsSync(p)) errs.push(`manifest: ${k} -> "${p}" missing`);
for (const k of ["boot_cmd", "health_path", "install_cmd"]) if (!cfg[k]) errs.push(`manifest: missing ${k}`);

// (b) determinism in src/
const banned = [/\bDate\.now\s*\(/, /\bMath\.random\s*\(/, /new Date\s*\(\s*\)/];
const walk = d => { for (const e of readdirSync(d)) { const p = join(d, e); statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") && banned.forEach(re => re.test(readFileSync(p, "utf8")) && errs.push(`determinism: ${p} uses ${re}`)); } };
if (existsSync("src")) walk("src");

// (c) backend contract <-> test coverage: every openapi path referenced in a contract test
const paths = [...readFileSync(backendContract, "utf8").matchAll(/^\s{2}(\/\S+):/gm)].map(m => m[1]);
const ctText = readdirSync(ctDir).filter(f => f.endsWith(".ts")).map(f => readFileSync(join(ctDir, f), "utf8")).join("\n");
for (const p of paths) if (!ctText.includes(p)) errs.push(`coverage: openapi path "${p}" not referenced by any ${ctDir} test`);

// (d) commit-shape: feat/fix touching src must add/change a contract OR ui test
try {
  const subj = execFileSync("git", ["log", "-1", "--format=%s", "HEAD"], { encoding: "utf8" }).trim();
  if (/^(feat|fix)(\(|!|:)/i.test(subj)) {
    const ns = execFileSync("git", ["diff", "--name-only", "HEAD~1", "HEAD"], { encoding: "utf8" }).trim().split("\n");
    if (ns.some(f => f.startsWith("src/")) && !ns.some(f => f.startsWith(ctDir + "/") || f.startsWith(uiDir + "/")))
      errs.push(`commit-shape: feat/fix changes src/ but adds no ${ctDir}/ or ${uiDir}/ test`);
  }
} catch {}

if (errs.length) { console.error("lint:conventions FAILED:\n - " + errs.join("\n - ")); process.exit(1); }
console.log("lint:conventions OK");
