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
  // M8: fixed name with cleanup in beforeAll
  const name = "test-app-scaffold";
  const target = join(TMP, name);

  beforeAll(() => { rmSync(target, { recursive: true, force: true }); });
  afterAll(() => { rmSync(target, { recursive: true, force: true }); });

  test("scaffolds a new repo with expected files", () => {
    run(["create", "web-app", name, TMP]);
    expect(existsSync(join(target, "src/server.ts"))).toBe(true);
    expect(existsSync(join(target, "extraction.json"))).toBe(true);
    expect(existsSync(join(target, "CLAUDE.md"))).toBe(true);
    expect(existsSync(join(target, "mission-control/product_spec.md"))).toBe(true);
    expect(existsSync(join(target, "mission-control/testing-guidelines.md"))).toBe(true);
    expect(existsSync(join(target, "tests/api/health.api.test.ts"))).toBe(true);
    expect(existsSync(join(target, ".git"))).toBe(true);
  });

  test("substitutes the name into package.json", () => {
    const pkg = JSON.parse(readFileSync(join(target, "package.json"), "utf8"));
    expect(pkg.name).toBe(name);
  });

  test("does NOT copy node_modules", () => {
    expect(existsSync(join(target, "node_modules"))).toBe(false);
  });

  // H7: check e.status (exit code) for error exits
  test("exits 1 if target already exists", () => {
    try {
      run(["create", "web-app", name, TMP]);
      throw new Error("should have thrown");
    } catch (e: unknown) {
      if (e instanceof Error && "status" in e) {
        expect((e as Error & { status: number }).status).toBe(1);
      } else {
        throw e;
      }
    }
  });

  test("exits 2 on bad kind", () => {
    try {
      run(["create", "bad-kind", "x", TMP]);
      throw new Error("should have thrown");
    } catch (e: unknown) {
      if (e instanceof Error && "status" in e) {
        expect((e as Error & { status: number }).status).toBe(2);
      } else {
        throw e;
      }
    }
  });

  test("exits 2 on missing name", () => {
    try {
      run(["create", "web-app"]);
      throw new Error("should have thrown");
    } catch (e: unknown) {
      if (e instanceof Error && "status" in e) {
        expect((e as Error & { status: number }).status).toBe(2);
      } else {
        throw e;
      }
    }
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
    try {
      run(["verify", bad]);
      throw new Error("should have thrown");
    } catch (e: unknown) {
      if (e instanceof Error && "status" in e) {
        expect((e as Error & { status: number }).status).toBe(1);
      } else {
        throw e;
      }
    } finally {
      rmSync(bad, { recursive: true, force: true });
    }
  });
});

// ──────────────────────── extract ────────────────────────

describe("extract", () => {
  const mockRepo = join(ROOT, "tests/data/mini-repo");
  const featSha = execFileSync("git", ["-C", mockRepo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const featShort = featSha.slice(0, 7);
  const outDir = join(ROOT, "out", `mini-repo-${featShort}`);

  beforeAll(() => { rmSync(outDir, { recursive: true, force: true }); });
  afterAll(() => { rmSync(outDir, { recursive: true, force: true }); });

  // H4: un-skipped extract integration tests
  test("extracts a SWE-Bench task from a mock-input commit", () => {
    run(["extract", mockRepo, featSha]);
    expect(existsSync(join(outDir, "tests/config.json"))).toBe(true);
    expect(existsSync(join(outDir, "solution/gold.patch"))).toBe(true);
    expect(existsSync(join(outDir, "environment/Dockerfile"))).toBe(true);
    expect(existsSync(join(outDir, "instruction.md"))).toBe(true);
  });

  test("config.json has correct base_commit and non-empty patches", () => {
    const cfg = JSON.parse(readFileSync(join(outDir, "tests/config.json"), "utf8"));
    const baseSha = execFileSync("git", ["-C", mockRepo, "rev-parse", `${featSha}^`], { encoding: "utf8" }).trim();
    expect(cfg.base_commit).toBe(baseSha);
    expect(cfg.patch.length).toBeGreaterThan(0);
    expect(cfg.test_patch.length).toBeGreaterThan(0);
  });

  test("FAIL_TO_PASS is non-empty (red->green derived)", () => {
    const cfg = JSON.parse(readFileSync(join(outDir, "tests/config.json"), "utf8"));
    expect(cfg.fail_to_pass.length).toBeGreaterThan(0);
  });

  test("PASS_TO_PASS contains the pre-existing health test", () => {
    const cfg = JSON.parse(readFileSync(join(outDir, "tests/config.json"), "utf8"));
    expect(cfg.pass_to_pass.some((t: string) => t.toLowerCase().includes("health"))).toBe(true);
  });
});
