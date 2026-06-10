import { test, expect, describe } from "bun:test";
import { parseBunTestOutput, parseTestNames, classifyFiles } from "../extractor/index.ts";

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

describe("parseTestNames", () => {
  test("extracts test names from test source", () => {
    const src = `
test("health returns ok", async () => {});
test("echo works", () => {});
`;
    expect(parseTestNames(src)).toEqual(["health returns ok", "echo works"]);
  });

  test("handles skipIf", () => {
    const src = `test.skipIf(!RUN)("browser test", async () => {});`;
    expect(parseTestNames(src)).toEqual(["browser test"]);
  });

  test("returns empty for no tests", () => {
    expect(parseTestNames("const x = 1;")).toEqual([]);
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
      { st: "A", path: "tests/ui/new.browser.test.ts" },
      { st: "M", path: "tests/unit/internal.test.ts" },
    ];
    const result = classifyFiles(files, cfg);
    expect(result.srcPaths).toEqual(["src/server.ts"]);
    expect(result.changedTests).toHaveLength(2);
    expect(result.changedTests.map(t => t.path)).toEqual([
      "tests/api/new.test.ts",
      "tests/ui/new.browser.test.ts",
    ]);
  });

  test("excludes unit tests from eligible tests", () => {
    const files = [{ st: "A", path: "tests/unit/foo.test.ts" }];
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
