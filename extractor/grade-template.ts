// grade-template.ts — Self-contained grading script emitted into SWE-Bench task output.
// This file is type-checked and editable as normal TS, but runs inside the Docker container
// (not imported by the extractor). It is read by emitGrader() via readFileSync and copied verbatim.
//
// KEEP IN SYNC: the regex below must match parseBunTestOutput in parsers.ts.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
mkdirSync("/logs/verifier", { recursive: true });
const out = readFileSync("/tmp/out.txt", "utf8");
const tests: any[] = []; const seen = new Set<string>();
for (const m of out.matchAll(/^\((pass|fail)\)\s+(.+?)(?:\s+\[[\d.]+\s*m?s\])?$/gm)) {
  const name = m[2].trim(); if (seen.has(name)) continue; seen.add(name);
  tests.push({ name, status: m[1] === "pass" ? "PASSED" : "FAILED" });
}
writeFileSync("/logs/verifier/output.json", JSON.stringify({ tests }, null, 2));
const cfg = JSON.parse(readFileSync("/tests/config.json", "utf8"));
const req = [...cfg.fail_to_pass, ...cfg.pass_to_pass];
const passed = new Set(tests.filter(t => t.status === "PASSED").map(t => t.name));
const solved = req.every(n => passed.has(n));
writeFileSync("/logs/verifier/reward.txt", solved ? "1" : "0");
console.log(`required=${req.length} passed=${req.filter(n => passed.has(n)).length} solved=${solved}`);
