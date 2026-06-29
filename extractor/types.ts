// Shared types for the aaiforge extractor and CLI.

/** The shape of extraction.json — the manifest that configures a product repo for task extraction.
 *  Field names use snake_case to match the JSON file on disk. */
export interface ExtractionManifest {
  runtime: string;
  /** Shell command string used to boot the app (e.g. "PORT=${PORT} bun src/server.ts"). */
  boot_cmd: string;
  health_path: string;
  spec_file: string;
  test_tiers: {
    api?: string;
    ui?: string;
    unit?: string;
  };
  install_cmd: string;
  /** Test runner to use for grading: "bun" (default) or "pytest". Determines how API tests are executed and parsed. */
  test_runner?: string;
}

/** The result returned by extract(). */
export interface ExtractResult {
  base: string;
  subject: string;
  FAIL_TO_PASS: string[];
  PASS_TO_PASS: string[];
  outDir: string;
  /** Non-fatal issues surfaced during extraction; the task was still produced. */
  warnings: string[];
  /** Whether the commit changed the product spec. */
  specChanged: boolean;
  /** Whether the commit changed implementation code (the gold patch is non-empty). */
  codeChanged: boolean;
  /** Number of API (graded) test files the commit changed. */
  apiTestsChanged: number;
}

/** Options for emitArtifacts(). */
export interface EmitArtifactsOptions {
  outDir: string;
  repo: {
    repoName: string;
    taskName: string;
    repoPath: string;
    base: string;
    commit: string;
    gitShow: (ref: string) => string;
  };
  patches: {
    /** The product-spec change rendered as a readable, section-anchored diff for instruction.md. */
    specDiff: string;
    goldPatch: string;
    testPatch: string;
  };
  tests: {
    apiDir: string;
    FAIL_TO_PASS: string[];
    PASS_TO_PASS: string[];
    changedTests: Array<{ st: string; path: string }>;
  };
  config: {
    specFile: string;
    installCmd: string;
    runtime: string;
    testRunner: string;
  };
}
