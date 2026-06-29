import { test, expect, describe } from "bun:test";
import { parseBunTestOutput, parsePytestOutput, classifyFiles } from "../extractor/index.ts";

describe("parseBunTestOutput", () => {
  test("parses pass/fail lines from bun test output", () => {
    const output = `
(pass) health returns ok [1.2ms]
(fail) echo fails [0.5ms]
(pass) another test [3ms]
`;
    const result = parseBunTestOutput(output);
    expect(result["health returns ok"]).toBe("PASSED");
    expect(result["echo fails"]).toBe("FAILED");
    expect(result["another test"]).toBe("PASSED");
  });

  test("ignores non-test lines", () => {
    const output = "some random output\n(pass) only test [1ms]\nerror: something";
    const result = parseBunTestOutput(output);
    expect(Object.keys(result)).toEqual(["only test"]);
  });

  test("returns empty for empty input", () => {
    expect(parseBunTestOutput("")).toEqual({});
  });

  test("first occurrence wins on duplicate names", () => {
    const output = "(pass) dup [1ms]\n(fail) dup [2ms]";
    const result = parseBunTestOutput(output);
    expect(result["dup"]).toBe("PASSED");
    expect(Object.keys(result)).toHaveLength(1);
  });
});

describe("classifyFiles", () => {
  const cfg = {
    spec_file: "mission-control/product_spec.md",
    test_tiers: { api: "tests/api", ui: "tests/ui", unit: "tests/unit" },
  };

  test("separates spec, src, and test files", () => {
    const files = [
      { st: "M", path: "mission-control/product_spec.md" },
      { st: "M", path: "src/server.ts" },
      { st: "A", path: "tests/api/new.test.ts" },
      { st: "M", path: "tests/unit/internal.test.ts" },
    ];
    const result = classifyFiles(files, cfg);
    expect(result.srcPaths).toEqual(["src/server.ts"]);
    expect(result.changedTests).toHaveLength(1);
    expect(result.changedTests.map(t => t.path)).toEqual(["tests/api/new.test.ts"]);
  });

  test("excludes unit tests from eligible tests", () => {
    const files = [{ st: "A", path: "tests/unit/foo.test.ts" }];
    const result = classifyFiles(files, cfg);
    expect(result.changedTests).toHaveLength(0);
    expect(result.srcPaths).toEqual([]);
  });

  test("UI tier is repo-local: excluded from both graded tests and srcPaths", () => {
    // Only the API tier is extraction-eligible. UI tests (both happy-dom *.ui.test.ts and any
    // *.browser.test.ts) must be ignored — never graded, never folded into the gold patch.
    const files = [
      { st: "A", path: "tests/ui/app.ui.test.ts" },
      { st: "D", path: "tests/ui/app.browser.test.ts" },
    ];
    const result = classifyFiles(files, cfg);
    expect(result.changedTests).toHaveLength(0);
    expect(result.srcPaths).toEqual([]);
  });

  test("excludes deleted test files", () => {
    const files = [{ st: "D", path: "tests/api/old.test.ts" }];
    const result = classifyFiles(files, cfg);
    expect(result.changedTests).toHaveLength(0);
  });

  test("excludes meta/config files from srcPaths", () => {
    const files = [
      { st: "M", path: "package.json" },
      { st: "M", path: "tsconfig.json" },
      { st: "M", path: ".gitignore" },
      { st: "M", path: "CLAUDE.md" },
      { st: "M", path: "extraction.json" },
      { st: "M", path: "bun.lock" },
      { st: "M", path: "README.md" },
      { st: "M", path: "src/server.ts" },
    ];
    const result = classifyFiles(files, cfg);
    expect(result.srcPaths).toEqual(["src/server.ts"]);
  });
});

// -- regex sync between parsers.ts and grade.ts template --

describe("parseBunTestOutput / grade.ts regex sync", () => {
  // The regex in parsers.ts and the one emitted into grade.ts (via artifacts.ts) must agree.
  // This test runs both on the same battery of inputs and asserts identical results.
  // grade.ts uses: /^\((pass|fail)\)\s+(.+?)(?:\s+\[[\d.]+\s*m?s\])?$/gm  (same pattern)

  const gradeRegex = /^\((pass|fail)\)\s+(.+?)(?:\s+\[[\d.]+\s*m?s\])?$/gm;

  function parseWithGradeRegex(output: string): Record<string, "PASSED" | "FAILED"> {
    const r: Record<string, "PASSED" | "FAILED"> = {};
    for (const m of output.matchAll(gradeRegex)) {
      const name = m[2].trim();
      if (!(name in r)) r[name] = m[1] === "pass" ? "PASSED" : "FAILED";
    }
    return r;
  }

  const cases = [
    "(pass) health returns ok [1.2ms]",
    "(fail) echo fails [0.5ms]",
    "(pass) another test [3ms]",
    "(pass) test with special chars: {ok:true} [10ms]",
    "(fail) multi word test name [200ms]",
    "(pass) no-timing-bracket",
    "not a test line",
    "(pass) edge [1ms]\n(fail) edge [2ms]",
    "",
    "(pass) unicode test éèê [5ms]",
  ];

  test("both regexes produce identical results for a battery of inputs", () => {
    for (const input of cases) {
      const fromParser = parseBunTestOutput(input);
      const fromGrade = parseWithGradeRegex(input);
      expect(fromParser).toEqual(fromGrade);
    }
  });
});

describe("parsePytestOutput", () => {
  test("parses PASSED/FAILED lines from pytest -v output", () => {
    const output = `
tests/test_api.py::test_health PASSED
tests/test_api.py::test_echo FAILED
tests/test_api.py::test_another PASSED [ 33%]
`;
    const result = parsePytestOutput(output);
    expect(result["tests/test_api.py::test_health"]).toBe("PASSED");
    expect(result["tests/test_api.py::test_echo"]).toBe("FAILED");
    expect(result["tests/test_api.py::test_another"]).toBe("PASSED");
  });

  test("parses alternative FAILED first ordering", () => {
    const output = "FAILED tests/test_api.py::test_fail\nPASSED tests/test_api.py::test_ok";
    const result = parsePytestOutput(output);
    expect(result["tests/test_api.py::test_fail"]).toBe("FAILED");
    expect(result["tests/test_api.py::test_ok"]).toBe("PASSED");
  });

  test("ignores non-test lines and handles skipped", () => {
    const output = "platform linux\ntests/test_api.py::test_ok PASSED\ntests/test_api.py::test_skip SKIPPED\nsome random";
    const result = parsePytestOutput(output);
    expect(result["tests/test_api.py::test_ok"]).toBe("PASSED");
    // SKIPPED is treated as FAILED by parser to be conservative, but we check it's recorded
    expect("tests/test_api.py::test_skip" in result).toBe(true);
  });

  test("returns empty for empty input", () => {
    expect(parsePytestOutput("")).toEqual({});
  });

  test("first occurrence wins on duplicate names", () => {
    const output = "tests/a.py::test_dup PASSED\ntests/a.py::test_dup FAILED";
    const result = parsePytestOutput(output);
    expect(result["tests/a.py::test_dup"]).toBe("PASSED");
    expect(Object.keys(result)).toHaveLength(1);
  });
});

describe("parsePytestOutput / grade.py regex sync", () => {
  // Python grade template uses same regex patterns as parsePytestOutput; ensure sync conceptually.
  // We test representative cases here; full sync checked by Python template mirroring TS logic.
  const cases = [
    "tests/test_api.py::test_health PASSED",
    "tests/test_api.py::test_echo FAILED",
    "FAILED tests/test_api.py::test_fail",
    "PASSED tests/test_api.py::test_ok",
    "tests/test_api.py::test_skip SKIPPED",
    "not a test",
    "",
  ];
  test("parses representative pytest cases without throwing", () => {
    for (const input of cases) {
      const result = parsePytestOutput(input);
      expect(typeof result).toBe("object");
    }
  });
});
