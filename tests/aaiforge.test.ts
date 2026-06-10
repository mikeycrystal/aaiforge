import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { existsSync, readFileSync, rmSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const CLI = join(ROOT, "cli", "aaiforge.ts");
const run = (args: string[], opts?: { cwd?: string }) =>
  execFileSync("bun", [CLI, ...args], { encoding: "utf8", cwd: opts?.cwd ?? ROOT, ...opts });

const TMP = join(ROOT, "out", "_test_tmp");

beforeAll(() => { mkdirSync(TMP, { recursive: true }); });
afterAll(() => { rmSync(TMP, { recursive: true, force: true }); });

// ──────────────────────── create ────────────────────────

describe("create", () => {
  const name = "test-app-" + Date.now();
  const target = join(TMP, name);

  afterAll(() => { rmSync(target, { recursive: true, force: true }); });

  test("scaffolds a new repo with expected files", () => {
    run(["create", "web-app", name, TMP]);
    expect(existsSync(join(target, "src/server.ts"))).toBe(true);
    expect(existsSync(join(target, "src/echo.ts"))).toBe(true);
    expect(existsSync(join(target, "extraction.json"))).toBe(true);
    expect(existsSync(join(target, "CLAUDE.md"))).toBe(true);
    expect(existsSync(join(target, "CONVENTIONS.md"))).toBe(true);
    expect(existsSync(join(target, "mission-control/product_spec.md"))).toBe(true);
    expect(existsSync(join(target, "tests/contract/echo.contract.test.ts"))).toBe(true);
    expect(existsSync(join(target, "tests/ui/echo.browser.test.ts"))).toBe(true);
    expect(existsSync(join(target, "tests/unit/echo.unit.test.ts"))).toBe(true);
    expect(existsSync(join(target, ".git"))).toBe(true);
  });

  test("substitutes the name into package.json", () => {
    const pkg = JSON.parse(readFileSync(join(target, "package.json"), "utf8"));
    expect(pkg.name).toBe(name);
  });

  test("does NOT copy node_modules", () => {
    expect(existsSync(join(target, "node_modules"))).toBe(false);
  });

  test("exits 1 if target already exists", () => {
    expect(() => run(["create", "web-app", name, TMP])).toThrow();
  });

  test("exits 2 on bad kind", () => {
    expect(() => run(["create", "bad-kind", "x", TMP])).toThrow();
  });

  test("exits 2 on missing name", () => {
    expect(() => run(["create", "web-app"])).toThrow();
  });
});

// ──────────────────────── verify ────────────────────────

describe("verify", () => {
  test("passes on a conforming repo (the template itself)", () => {
    const out = run(["verify", join(ROOT, "templates/web-app")]);
    expect(out).toContain("verify OK");
  });

  test("fails when extraction.json is missing", () => {
    const bad = join(TMP, "no-manifest");
    mkdirSync(bad, { recursive: true });
    expect(() => run(["verify", bad])).toThrow();
    rmSync(bad, { recursive: true, force: true });
  });
});

// ──────────────────────── extract ────────────────────────

describe("extract", () => {
  const fixtureRepo = join(ROOT, "tests/fixtures/mini-repo");
  const featSha = execFileSync("git", ["-C", fixtureRepo, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
  const outDir = join(ROOT, "out", `mini-repo-${featSha}`);

  afterAll(() => { rmSync(outDir, { recursive: true, force: true }); });

  // TODO: extract integration tests require the extractor to support `bun test` repos
  // (currently uses `node --test`). Skipped until extractor consolidation (roadmap #2).
  test.skip("extracts a SWE-Bench task from a fixture commit", () => {
    run(["extract", fixtureRepo, featSha]);
    expect(existsSync(join(outDir, "tests/config.json"))).toBe(true);
    expect(existsSync(join(outDir, "solution/gold.patch"))).toBe(true);
    expect(existsSync(join(outDir, "environment/Dockerfile"))).toBe(true);
    expect(existsSync(join(outDir, "instruction.md"))).toBe(true);
  });

  test.skip("config.json has correct base_commit and non-empty patches", () => {
    const cfg = JSON.parse(readFileSync(join(outDir, "tests/config.json"), "utf8"));
    const baseSha = execFileSync("git", ["-C", fixtureRepo, "rev-parse", `${featSha}^`], { encoding: "utf8" }).trim();
    expect(cfg.base_commit).toBe(baseSha);
    expect(cfg.patch.length).toBeGreaterThan(0);
    expect(cfg.test_patch.length).toBeGreaterThan(0);
  });

  test.skip("FAIL_TO_PASS is non-empty (red->green derived)", () => {
    const cfg = JSON.parse(readFileSync(join(outDir, "tests/config.json"), "utf8"));
    expect(cfg.fail_to_pass.length).toBeGreaterThan(0);
  });

  test.skip("PASS_TO_PASS contains the pre-existing health test", () => {
    const cfg = JSON.parse(readFileSync(join(outDir, "tests/config.json"), "utf8"));
    expect(cfg.pass_to_pass.some((t: string) => t.toLowerCase().includes("health"))).toBe(true);
  });
});
