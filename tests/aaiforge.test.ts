import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { existsSync, readFileSync, rmSync, mkdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve, basename } from "node:path";
import { tmpdir } from "node:os";

const ROOT = resolve(import.meta.dir, "..");
const CLI = join(ROOT, "cli", "aaiforge.ts");

// Put ...opts before encoding so caller opts cannot silently override encoding
const run = (args: string[], opts?: { cwd?: string }) =>
  execFileSync("bun", [CLI, ...args], { ...opts, encoding: "utf8", cwd: opts?.cwd ?? ROOT });

// Shared helper to assert a CLI invocation exits with a specific code
function expectExitCode(args: string[], code: number, opts?: { cwd?: string }) {
  try {
    run(args, opts);
    throw new Error("should have thrown");
  } catch (e: unknown) {
    if (e instanceof Error && "status" in e) {
      expect((e as Error & { status: number }).status).toBe(code);
    } else {
      throw e;
    }
  }
}

/** Create a minimal mock repo with extraction.json, spec, src, and test dirs.
 *  The mock uses bare Bun.serve, not Elysia like the template. This divergence is intentional:
 *  the extractor is server-framework-agnostic — it only reads git diffs and runs tests, never
 *  parses the server. Using Elysia here would require installing elysia in the temp dir during
 *  tests, which is slow and fragile.
 *
 *  The mock boot.ts is a simplified version of the template's boot.ts: it shares the same protocol
 *  (stdout JSON with `port`, then health-check polling) but omits ECONNREFUSED-specific retry
 *  filtering and uses a shorter error message. This is fine because integration tests only exercise
 *  the extractor's git/diff/test-runner pipeline, not the boot code's error handling. */
function createMockRepo(dir: string): void {
  mkdirSync(join(dir, "mission-control"), { recursive: true });
  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "tests/api"), { recursive: true });
  mkdirSync(join(dir, "tests/ui"), { recursive: true });
  mkdirSync(join(dir, "tests/unit"), { recursive: true });
  writeFileSync(join(dir, "tests/ui/.gitkeep"), "");
  writeFileSync(join(dir, "tests/unit/.gitkeep"), "");

  writeFileSync(join(dir, "extraction.json"), JSON.stringify({
    runtime: "bun", boot_cmd: "PORT=${PORT} bun src/server.ts", health_path: "/api/health",
    spec_file: "mission-control/product_spec.md",
    test_tiers: { api: "tests/api", ui: "tests/ui", unit: "tests/unit" },
    install_cmd: "bun install",
  }, null, 2));

  writeFileSync(join(dir, "package.json"), JSON.stringify({
    name: "mini", type: "module",
    scripts: { start: "bun src/server.ts", test: "bun test" },
  }, null, 2));

  writeFileSync(join(dir, "mission-control/product_spec.md"),
    "# Mini -- Spec\n\n## Backend\n\n- `GET /api/health` -> `200 {ok: true}`.\n");

  writeFileSync(join(dir, "src/server.ts"),
    `const srv = Bun.serve({\n  port: Number(process.env.PORT ?? 3000),\n  routes: {\n    "/api/health": () => Response.json({ ok: true }),\n  },\n});\nconsole.log(JSON.stringify({ msg: "listening", port: srv.port }));\n`);

  // Simplified boot.ts for the mock repo — uses a simplified version because the extractor is
  // framework-agnostic (it only reads git diffs and runs tests, never parses server code).
  // The template's boot.ts has more robust error handling (ECONNREFUSED-specific catch).
  writeFileSync(join(dir, "tests/api/boot.ts"),
    `export interface Server { baseUrl: string; stop: () => void; }\n\n// Max retry attempts for server startup and health check.\n// 80 iterations * 100ms sleep = 8 seconds max wait.\nconst MAX_RETRIES = 80;\n\nexport async function startServer(): Promise<Server> {\n  const p = Bun.spawn(["bun", "src/server.ts"], {\n    env: { ...process.env, PORT: "0" },\n    stdout: "pipe", stderr: "ignore",\n  });\n  const reader = p.stdout.getReader();\n  const decoder = new TextDecoder();\n  let buf = "";\n  let port: number | undefined;\n  for (let i = 0; i < MAX_RETRIES; i++) {\n    const { value, done } = await reader.read();\n    if (done) break;\n    buf += decoder.decode(value, { stream: true });\n    const nlIdx = buf.indexOf("\\n");\n    if (nlIdx !== -1) {\n      try { port = JSON.parse(buf.slice(0, nlIdx)).port; break; } catch {}\n    }\n    await Bun.sleep(100);\n  }\n  reader.releaseLock();\n  if (!port) { p.kill(); throw new Error("server did not report its port"); }\n  const baseUrl = \`http://127.0.0.1:\${port}\`;\n  for (let i = 0; i < MAX_RETRIES; i++) {\n    try {\n      const r = await fetch(baseUrl + "/api/health");\n      if (r.ok) return { baseUrl, stop: () => p.kill() };\n    } catch (e: unknown) {\n      if (e instanceof TypeError && (e.message.includes("ECONNREFUSED") || e.message.includes("ConnectionRefused") || e.message.includes("Unable to connect"))) {\n        await Bun.sleep(100);\n        continue;\n      }\n      throw e;\n    }\n    await Bun.sleep(100);\n  }\n  p.kill();\n  throw new Error("timeout");\n}\n`);

  writeFileSync(join(dir, "tests/api/health.api.test.ts"),
    `import { test, expect, beforeAll, afterAll } from "bun:test";\nimport { startServer, type Server } from "./boot.ts";\n\nlet srv: Server;\nbeforeAll(async () => { srv = await startServer(); });\nafterAll(() => srv?.stop());\n\ntest("health", async () => {\n  const r = await fetch(srv.baseUrl + "/api/health");\n  expect(r.status).toBe(200);\n});\n`);
}

// -- shared feat-commit content (the "greet" feature) --

const GREET_SRC =
  `export function greet(name: string): { greeting: string } {\n  return { greeting: "hello " + name };\n}\n`;

const SERVER_WITH_GREET =
  `import { greet } from "./greet.ts";\n\nconst srv = Bun.serve({\n  port: Number(process.env.PORT ?? 3000),\n  routes: {\n    "/api/health": () => Response.json({ ok: true }),\n    "/api/greet": {\n      POST: async (r: Request) => {\n        const { name } = (await r.json()) as { name: string };\n        return Response.json(greet(name));\n      },\n    },\n  },\n});\nconsole.log(JSON.stringify({ msg: "listening", port: srv.port }));\n`;

const GREET_TEST =
  `import { test, expect, beforeAll, afterAll } from "bun:test";\nimport { startServer, type Server } from "./boot.ts";\n\nlet srv: Server;\nbeforeAll(async () => { srv = await startServer(); });\nafterAll(() => srv?.stop());\n\ntest("greet returns hello", async () => {\n  const r = await fetch(srv.baseUrl + "/api/greet", {\n    method: "POST",\n    headers: { "content-type": "application/json" },\n    body: JSON.stringify({ name: "world" }),\n  });\n  const b = (await r.json()) as { greeting: string };\n  expect(b.greeting).toBe("hello world");\n});\n`;

// An API test that already passes at base (asserts health) — used to produce an empty FAIL_TO_PASS.
const HEALTH2_TEST =
  `import { test, expect, beforeAll, afterAll } from "bun:test";\nimport { startServer, type Server } from "./boot.ts";\n\nlet srv: Server;\nbeforeAll(async () => { srv = await startServer(); });\nafterAll(() => srv?.stop());\n\ntest("health again", async () => {\n  const r = await fetch(srv.baseUrl + "/api/health");\n  expect(r.status).toBe(200);\n});\n`;

const SPEC_WITH_GREET =
  "# Mini -- Spec\n\n## Backend\n\n- `GET /api/health` -> `200 {ok: true}`.\n\n## Feature: greet\n\n- `greet(name)` returns `{ greeting: \"hello <name>\" }`.\n";

function gitCommit(dir: string, msg: string): void {
  execFileSync("git", ["-C", dir, "add", "."]);
  execFileSync("git", ["-C", dir, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", msg]);
}

/** Build a mock repo with a base commit and a feature commit, returning the feature SHA.
 *  Options shape the feature commit so individual warning paths can be exercised:
 *  - hasManifest=false  -> no extraction.json (best-effort defaults warning)
 *  - changeSpec=false   -> feature commit does not touch the spec (no-spec-change warning)
 *  - redGreen=false     -> feature adds an already-passing API test (empty FAIL_TO_PASS warning) */
function buildFeatRepo(
  dir: string,
  opts: { hasManifest?: boolean; changeSpec?: boolean; redGreen?: boolean } = {}
): string {
  const { hasManifest = true, changeSpec = true, redGreen = true } = opts;
  rmSync(dir, { recursive: true, force: true });
  createMockRepo(dir);
  if (!hasManifest) rmSync(join(dir, "extraction.json"), { force: true });

  execFileSync("git", ["init", "-q"], { cwd: dir });
  gitCommit(dir, "base: mini");
  // Install deps so bun test works in the worktree (the mock has no external deps, so this is cheap).
  execFileSync("bun", ["install"], { cwd: dir, stdio: "ignore" });

  if (changeSpec) writeFileSync(join(dir, "mission-control/product_spec.md"), SPEC_WITH_GREET);
  if (redGreen) {
    writeFileSync(join(dir, "src/greet.ts"), GREET_SRC);
    writeFileSync(join(dir, "src/server.ts"), SERVER_WITH_GREET);
    writeFileSync(join(dir, "tests/api/greet.api.test.ts"), GREET_TEST);
  } else {
    writeFileSync(join(dir, "tests/api/health2.api.test.ts"), HEALTH2_TEST);
  }
  gitCommit(dir, "feat: change");
  return execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
}

const TMP = mkdtempSync(join(tmpdir(), "aaiforge-test-"));

afterAll(() => { rmSync(TMP, { recursive: true, force: true }); });

// -- dispatch --

describe("dispatch", () => {
  test("unknown command exits 2", () => {
    expectExitCode(["badcmd"], 2);
  });
});

// -- create --

describe("create", () => {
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

  test("exits 1 if target already exists", () => {
    expectExitCode(["create", "web-app", name, TMP], 1);
  });

  test("exits 2 on bad kind", () => {
    expectExitCode(["create", "bad-kind", "x", TMP], 2);
  });

  test("exits 2 on missing name", () => {
    expectExitCode(["create", "web-app"], 2);
  });
});

// -- generate --

describe("generate", () => {
  // Create mini-repo programmatically instead of using a committed git repo fixture.
  const mockRepo = join(TMP, "mini-repo");
  let featSha: string;
  let featShort: string;
  let outDir: string;

  beforeAll(() => {
    featSha = buildFeatRepo(mockRepo);
    featShort = featSha.slice(0, 7);
    outDir = join(mockRepo, "out", `mini-repo-${featShort}`);
    rmSync(outDir, { recursive: true, force: true });
    // Run the default generation once; the read-only assertions below share its output.
    run(["generate", "--repo", mockRepo, "--commit", featSha]);
  });

  afterAll(() => {
    rmSync(mockRepo, { recursive: true, force: true });
  });

  test("generates the full task artifact set", () => {
    expect(existsSync(join(outDir, "tests/config.json"))).toBe(true);
    expect(existsSync(join(outDir, "solution/gold.patch"))).toBe(true);
    expect(existsSync(join(outDir, "environment/Dockerfile"))).toBe(true);
    // The spec change is embedded in instruction.md, not shipped as environment/spec.patch.
    expect(existsSync(join(outDir, "environment/spec.patch"))).toBe(false);
    expect(existsSync(join(outDir, "instruction.md"))).toBe(true);
    expect(existsSync(join(outDir, "task.toml"))).toBe(true);
    expect(existsSync(join(outDir, "tests/test.patch"))).toBe(true);
  });

  test("instruction.md embeds the spec change as a diff; Dockerfile does not apply a spec patch", () => {
    const instr = readFileSync(join(outDir, "instruction.md"), "utf8");
    expect(instr).toContain("## Spec change:");
    expect(instr).toContain("```diff");
    const dockerfile = readFileSync(join(outDir, "environment/Dockerfile"), "utf8");
    expect(dockerfile).not.toContain("spec.patch");
    expect(dockerfile).not.toContain("git apply");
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

  test("default name drives task.toml name and instance_id", () => {
    const toml = readFileSync(join(outDir, "task.toml"), "utf8");
    expect(toml).toContain(`name = "codimango/mini-repo-${featShort}"`);
    const cfg = JSON.parse(readFileSync(join(outDir, "tests/config.json"), "utf8"));
    expect(cfg.instance_id).toBe(`aai_mini-repo-${featShort}`);
  });

  test("environment tarball is leak-free (feat commit pruned)", () => {
    const tball = join(outDir, "environment", "mini-repo.git.tar.zst");
    expect(existsSync(tball)).toBe(true);
    const ex = join(TMP, "leak-check");
    rmSync(ex, { recursive: true, force: true });
    mkdirSync(ex, { recursive: true });
    try {
      execFileSync("tar", ["--zstd", "-xf", tball, "-C", ex]);
      let present = true;
      try {
        execFileSync("git", ["-C", join(ex, "mini-repo.git"), "cat-file", "-e", featSha],
          { stdio: ["ignore", "ignore", "ignore"] });
      } catch { present = false; }
      expect(present).toBe(false);
    } finally {
      rmSync(ex, { recursive: true, force: true });
    }
  });

  test("--name drives name, instance_id, and output dir", () => {
    // Underscore exercises the relaxed charset (default names can carry one from the repo basename).
    const name = "greet_feature";
    const customOut = join(mockRepo, "out", name);
    run(["generate", "--repo", mockRepo, "--commit", featSha, "--name", name]);
    expect(existsSync(join(customOut, "task.toml"))).toBe(true);
    const toml = readFileSync(join(customOut, "task.toml"), "utf8");
    expect(toml).toContain(`name = "codimango/${name}"`);
    const cfg = JSON.parse(readFileSync(join(customOut, "tests/config.json"), "utf8"));
    expect(cfg.instance_id).toBe(`aai_${name}`);
  });

  test("--out writes to the given directory", () => {
    const customOut = join(TMP, "explicit-out");
    rmSync(customOut, { recursive: true, force: true });
    run(["generate", "--repo", mockRepo, "--commit", featSha, "--out", customOut]);
    expect(existsSync(join(customOut, "tests/config.json"))).toBe(true);
  });

  test("defaults to cwd and HEAD", () => {
    const defaultOut = join(mockRepo, "out", `mini-repo-${featShort}`);
    rmSync(defaultOut, { recursive: true, force: true });
    run(["generate"], { cwd: mockRepo });
    expect(existsSync(join(defaultOut, "tests/config.json"))).toBe(true);
  });
});

// -- generate: critical errors (exit 1, nothing written) --

describe("generate criticals", () => {
  test("exits 1 for non-existent repo path", () => {
    expectExitCode(["generate", "--repo", "/tmp/does-not-exist-aaiforge-test", "--commit", "abc1234"], 1);
  });

  test("exits 1 for an unresolvable commit", () => {
    const repo = join(TMP, "gen-bad-commit");
    buildFeatRepo(repo);
    expectExitCode(["generate", "--repo", repo, "--commit", "deadbeefdeadbeef"], 1);
  });

  test("exits 1 for a root commit (no parent), writing nothing", () => {
    const repo = join(TMP, "gen-root");
    rmSync(repo, { recursive: true, force: true });
    createMockRepo(repo);
    execFileSync("git", ["init", "-q"], { cwd: repo });
    gitCommit(repo, "root: only commit");
    expectExitCode(["generate", "--repo", repo, "--commit", "HEAD"], 1);
    expect(existsSync(join(repo, "out"))).toBe(false);
  });

  test("exits 1 for present-but-malformed extraction.json, writing nothing", () => {
    const repo = join(TMP, "gen-bad-json");
    rmSync(repo, { recursive: true, force: true });
    createMockRepo(repo);
    execFileSync("git", ["init", "-q"], { cwd: repo });
    gitCommit(repo, "base: mini");
    writeFileSync(join(repo, "extraction.json"), "NOT VALID JSON");
    gitCommit(repo, "break: malformed manifest");
    expectExitCode(["generate", "--repo", repo, "--commit", "HEAD"], 1);
    // loadManifest throws before any mkdir, so no task directory is written.
    expect(existsSync(join(repo, "out"))).toBe(false);
  });

  test("exits 2 on an unknown flag", () => {
    expectExitCode(["generate", "--bogus"], 2);
  });
});

// -- generate: --base (fold consecutive commits into one task) --

describe("generate ranges (--base)", () => {
  // base -> feat1 (greet feature, red->green) -> feat2 (spec-only tweak)
  const repo = join(TMP, "gen-range");
  let baseSha: string;
  let feat1: string;
  let feat2: string;

  beforeAll(() => {
    feat1 = buildFeatRepo(repo); // base + greet feature; feat1 is the greet commit
    baseSha = execFileSync("git", ["-C", repo, "rev-parse", `${feat1}^`], { encoding: "utf8" }).trim();
    writeFileSync(join(repo, "mission-control/product_spec.md"), SPEC_WITH_GREET + "\n<!-- follow-up tweak -->\n");
    gitCommit(repo, "docs: spec tweak");
    feat2 = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  });

  afterAll(() => { rmSync(repo, { recursive: true, force: true }); });

  test("--base parent-of-first folds both commits into one task", () => {
    const out = join(TMP, "range-out-folded");
    rmSync(out, { recursive: true, force: true });
    run(["generate", "--repo", repo, "--commit", feat2, "--base", baseSha, "--out", out]);
    const cfg = JSON.parse(readFileSync(join(out, "tests/config.json"), "utf8"));
    expect(cfg.base_commit).toBe(baseSha);                      // the explicit base, not feat2^
    expect(cfg.fail_to_pass).toContain("greet returns hello");  // greet (from feat1) folded into the range
    expect(cfg.patch).toContain("greet");                       // gold patch spans feat1
  });

  test("without --base, base defaults to the commit's parent", () => {
    const out = join(TMP, "range-out-single");
    rmSync(out, { recursive: true, force: true });
    // feat2 is spec-only, so the feat1..feat2 range carries no greet and no red->green test.
    run(["generate", "--repo", repo, "--commit", feat2, "--out", out]);
    const cfg = JSON.parse(readFileSync(join(out, "tests/config.json"), "utf8"));
    expect(cfg.base_commit).toBe(feat1);                        // default base = feat2^ = feat1
    expect(cfg.fail_to_pass).not.toContain("greet returns hello");
  });
});

describe("generate range criticals", () => {
  const repo = join(TMP, "gen-range-crit");
  let feat: string;

  beforeAll(() => { feat = buildFeatRepo(repo); });
  afterAll(() => { rmSync(repo, { recursive: true, force: true }); });

  test("exits 1 when --base equals --commit", () => {
    expectExitCode(["generate", "--repo", repo, "--commit", feat, "--base", feat], 1);
  });

  test("exits 1 when --base cannot be resolved", () => {
    expectExitCode(["generate", "--repo", repo, "--commit", feat, "--base", "deadbeefdeadbeef"], 1);
  });

  test("exits 1 when --base is not an ancestor of --commit", () => {
    const baseOfFeat = execFileSync("git", ["-C", repo, "rev-parse", `${feat}^`], { encoding: "utf8" }).trim();
    execFileSync("git", ["-C", repo, "checkout", "-q", "-b", "sibling", baseOfFeat]);
    writeFileSync(join(repo, "sibling.txt"), "x\n");
    gitCommit(repo, "sibling: divergent");
    const sib = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    execFileSync("git", ["-C", repo, "checkout", "-q", "-"]);
    expectExitCode(["generate", "--repo", repo, "--commit", feat, "--base", sib], 1);
  });
});

// -- generate: warnings (exit 0, task still produced) --

describe("generate warnings", () => {
  test("missing extraction.json -> best-effort defaults, task produced", () => {
    const repo = join(TMP, "gen-no-manifest");
    const sha = buildFeatRepo(repo, { hasManifest: false });
    const out = join(repo, "out", `${basename(repo)}-${sha.slice(0, 7)}`);
    const stdout = run(["generate", "--repo", repo, "--commit", sha]);
    expect(existsSync(join(out, "task.toml"))).toBe(true);
    expect(stdout).toContain("no extraction.json found");
  });

  test("no spec change -> warning, task produced", () => {
    const repo = join(TMP, "gen-no-spec");
    const sha = buildFeatRepo(repo, { changeSpec: false });
    const out = join(repo, "out", `${basename(repo)}-${sha.slice(0, 7)}`);
    const stdout = run(["generate", "--repo", repo, "--commit", sha]);
    expect(existsSync(join(out, "task.toml"))).toBe(true);
    expect(stdout).toContain("does not change the product spec");
  });

  test("empty FAIL_TO_PASS -> warning, task produced", () => {
    const repo = join(TMP, "gen-no-red-green");
    const sha = buildFeatRepo(repo, { redGreen: false });
    const out = join(repo, "out", `${basename(repo)}-${sha.slice(0, 7)}`);
    const stdout = run(["generate", "--repo", repo, "--commit", sha]);
    expect(existsSync(join(out, "task.toml"))).toBe(true);
    expect(stdout).toContain("no reward signal");
  });
});
