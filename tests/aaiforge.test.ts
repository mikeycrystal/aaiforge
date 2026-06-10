import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { existsSync, readFileSync, rmSync, mkdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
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

// -- verify --

describe("verify", () => {
  test("passes on a conforming repo (the template itself)", () => {
    const out = run(["verify", join(ROOT, "templates/web-app")]);
    expect(out).toContain("verify OK");
  });

  test("fails when extraction.json is missing", () => {
    const bad = join(TMP, "no-manifest");
    mkdirSync(bad, { recursive: true });
    try {
      expectExitCode(["verify", bad], 1);
    } finally {
      rmSync(bad, { recursive: true, force: true });
    }
  });

  // Verify detects test files that import from src/.
  // Note: app.ui.test.ts is allowed to import from src/ because it is a *.ui.test.ts file
  // (not a *.browser.test.ts file), so it is not extraction-eligible and not scanned.
  test("fails when a test imports from src/", () => {
    const repo = join(TMP, "verify-src-import");
    rmSync(repo, { recursive: true, force: true });
    mkdirSync(join(repo, "tests/api"), { recursive: true });
    mkdirSync(join(repo, "tests/ui"), { recursive: true });
    mkdirSync(join(repo, "tests/unit"), { recursive: true });
    mkdirSync(join(repo, "src"), { recursive: true });
    mkdirSync(join(repo, "mission-control"), { recursive: true });
    writeFileSync(join(repo, "mission-control/product_spec.md"), "# Spec\n");
    writeFileSync(join(repo, "extraction.json"), JSON.stringify({
      runtime: "bun", boot_cmd: "bun src/server.ts", health_path: "/api/health",
      spec_file: "mission-control/product_spec.md",
      test_tiers: { api: "tests/api", ui: "tests/ui", unit: "tests/unit" },
      install_cmd: "bun install",
    }));
    writeFileSync(join(repo, "tests/api/bad.test.ts"),
      `import { foo } from "../../src/foo.ts";\nimport { test } from "bun:test";\ntest("x", () => {});\n`);
    try {
      run(["verify", repo]);
      throw new Error("should have thrown");
    } catch (e: unknown) {
      if (e instanceof Error && "stderr" in e) {
        const stderr = (e as Error & { stderr: string }).stderr;
        expect(stderr).toContain("imports from src/");
      } else {
        throw e;
      }
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  // Verify detects nondeterministic calls in src/
  test("fails when src/ contains nondeterministic calls", () => {
    const repo = join(TMP, "verify-determinism");
    rmSync(repo, { recursive: true, force: true });
    mkdirSync(join(repo, "tests/api"), { recursive: true });
    mkdirSync(join(repo, "tests/ui"), { recursive: true });
    mkdirSync(join(repo, "tests/unit"), { recursive: true });
    mkdirSync(join(repo, "src"), { recursive: true });
    mkdirSync(join(repo, "mission-control"), { recursive: true });
    writeFileSync(join(repo, "mission-control/product_spec.md"), "# Spec\n");
    writeFileSync(join(repo, "extraction.json"), JSON.stringify({
      runtime: "bun", boot_cmd: "bun src/server.ts", health_path: "/api/health",
      spec_file: "mission-control/product_spec.md",
      test_tiers: { api: "tests/api", ui: "tests/ui", unit: "tests/unit" },
      install_cmd: "bun install",
    }));
    writeFileSync(join(repo, "src/bad.ts"), `export const now = Date.now();\n`);
    try {
      run(["verify", repo]);
      throw new Error("should have thrown");
    } catch (e: unknown) {
      if (e instanceof Error && "stderr" in e) {
        const stderr = (e as Error & { stderr: string }).stderr;
        expect(stderr).toContain("determinism");
      } else {
        throw e;
      }
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  // Verify detects feat commits that change src/ without adding tests
  test("fails when feat commit touches src/ without test change", () => {
    const repo = join(TMP, "verify-commit-shape");
    rmSync(repo, { recursive: true, force: true });
    mkdirSync(join(repo, "tests/api"), { recursive: true });
    mkdirSync(join(repo, "tests/ui"), { recursive: true });
    mkdirSync(join(repo, "tests/unit"), { recursive: true });
    mkdirSync(join(repo, "src"), { recursive: true });
    mkdirSync(join(repo, "mission-control"), { recursive: true });
    writeFileSync(join(repo, "mission-control/product_spec.md"), "# Spec\n");
    writeFileSync(join(repo, "extraction.json"), JSON.stringify({
      runtime: "bun", boot_cmd: "bun src/server.ts", health_path: "/api/health",
      spec_file: "mission-control/product_spec.md",
      test_tiers: { api: "tests/api", ui: "tests/ui", unit: "tests/unit" },
      install_cmd: "bun install",
    }));
    writeFileSync(join(repo, "src/app.ts"), `export const x = 1;\n`);
    // Initialize git repo with a base commit
    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["-C", repo, "add", "."]);
    execFileSync("git", ["-C", repo, "-c", "user.name=test", "-c", "user.email=t@t", "commit", "-qm", "base"]);
    // Now make a feat: commit that only touches src/
    writeFileSync(join(repo, "src/app.ts"), `export const x = 2;\n`);
    execFileSync("git", ["-C", repo, "add", "."]);
    execFileSync("git", ["-C", repo, "-c", "user.name=test", "-c", "user.email=t@t", "commit", "-qm", "feat: change app"]);
    try {
      run(["verify", repo]);
      throw new Error("should have thrown");
    } catch (e: unknown) {
      if (e instanceof Error && "stderr" in e) {
        const stderr = (e as Error & { stderr: string }).stderr;
        expect(stderr).toContain("commit-shape");
      } else {
        throw e;
      }
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});

// -- extract --

describe("extract", () => {
  // Create mini-repo programmatically instead of using a committed git repo fixture
  const mockRepo = join(TMP, "mini-repo");
  let featSha: string;
  let featShort: string;
  let outDir: string;

  beforeAll(() => {
    rmSync(mockRepo, { recursive: true, force: true });
    createMockRepo(mockRepo);

    // Initialize git repo and create base commit
    execFileSync("git", ["init", "-q"], { cwd: mockRepo });
    execFileSync("git", ["-C", mockRepo, "add", "."]);
    execFileSync("git", ["-C", mockRepo, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "base: mini"]);

    // Install deps so bun test works in the worktree
    execFileSync("bun", ["install"], { cwd: mockRepo, stdio: "ignore" });

    // Now add the feat commit: greet feature
    writeFileSync(join(mockRepo, "mission-control/product_spec.md"),
      "# Mini -- Spec\n\n## Backend\n\n- `GET /api/health` -> `200 {ok: true}`.\n\n## Feature: greet\n\n- `greet(name)` returns `{ greeting: \"hello <name>\" }`.\n");

    writeFileSync(join(mockRepo, "src/greet.ts"),
      `export function greet(name: string): { greeting: string } {\n  return { greeting: "hello " + name };\n}\n`);

    writeFileSync(join(mockRepo, "src/server.ts"),
      `import { greet } from "./greet.ts";\n\nconst srv = Bun.serve({\n  port: Number(process.env.PORT ?? 3000),\n  routes: {\n    "/api/health": () => Response.json({ ok: true }),\n    "/api/greet": {\n      POST: async (r: Request) => {\n        const { name } = (await r.json()) as { name: string };\n        return Response.json(greet(name));\n      },\n    },\n  },\n});\nconsole.log(JSON.stringify({ msg: "listening", port: srv.port }));\n`);

    writeFileSync(join(mockRepo, "tests/api/greet.api.test.ts"),
      `import { test, expect, beforeAll, afterAll } from "bun:test";\nimport { startServer, type Server } from "./boot.ts";\n\nlet srv: Server;\nbeforeAll(async () => { srv = await startServer(); });\nafterAll(() => srv?.stop());\n\ntest("greet returns hello", async () => {\n  const r = await fetch(srv.baseUrl + "/api/greet", {\n    method: "POST",\n    headers: { "content-type": "application/json" },\n    body: JSON.stringify({ name: "world" }),\n  });\n  const b = (await r.json()) as { greeting: string };\n  expect(b.greeting).toBe("hello world");\n});\n`);

    execFileSync("git", ["-C", mockRepo, "add", "."]);
    execFileSync("git", ["-C", mockRepo, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "feat: add greet"]);

    featSha = execFileSync("git", ["-C", mockRepo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    featShort = featSha.slice(0, 7);
    outDir = join(ROOT, "out", `mini-repo-${featShort}`);
    rmSync(outDir, { recursive: true, force: true });
  });

  afterAll(() => {
    if (outDir) rmSync(outDir, { recursive: true, force: true });
    rmSync(mockRepo, { recursive: true, force: true });
  });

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

  test("exits 1 for non-existent repo path", () => {
    expectExitCode(["extract", "/tmp/does-not-exist-aaiforge-test", "abc1234"], 1);
  });

  test("exits 1 for repo with invalid extraction.json", () => {
    const bad = join(TMP, "bad-extract-repo");
    rmSync(bad, { recursive: true, force: true });
    mkdirSync(bad, { recursive: true });
    writeFileSync(join(bad, "extraction.json"), "NOT VALID JSON");
    execFileSync("git", ["init", "-q"], { cwd: bad });
    execFileSync("git", ["-C", bad, "add", "."]);
    execFileSync("git", ["-C", bad, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "init"]);
    try {
      expectExitCode(["extract", bad, "HEAD"], 1);
    } finally {
      rmSync(bad, { recursive: true, force: true });
    }
  });
});
