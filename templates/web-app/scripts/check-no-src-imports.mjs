// Black-box gate: extraction-eligible verifiers (HTTP contract + real-browser UI) must not import src/.
// (The happy-dom *.ui.test.ts is a local dev stand-in and is exempt — the browser test is the verifier.)
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
const targets = [];
if (existsSync("tests/contract")) for (const f of readdirSync("tests/contract")) if (f.endsWith(".ts")) targets.push(join("tests/contract", f));
if (existsSync("tests/ui")) for (const f of readdirSync("tests/ui")) if (f.endsWith(".browser.test.ts")) targets.push(join("tests/ui", f));
const bad = targets.filter(f => /from\s+["'][^"']*\/src\//.test(readFileSync(f, "utf8")));
if (bad.length) { console.error("black-box tests MUST NOT import src/:", bad); process.exit(1); }
console.log("lint:extraction OK — contract + browser tests are black-box");
