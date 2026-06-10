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
}

/** The result returned by extract(). */
export interface ExtractResult {
  base: string;
  subject: string;
  FAIL_TO_PASS: string[];
  PASS_TO_PASS: string[];
  outDir: string;
}

/** Options for emitArtifacts(). */
export interface EmitArtifactsOptions {
  outDir: string;
  repo: {
    repoName: string;
    repoPath: string;
    base: string;
    commit: string;
    gitShow: (ref: string) => string;
  };
  patches: {
    specPatch: string;
    goldPatch: string;
    testPatch: string;
  };
  tests: {
    apiDir: string;
    uiDir: string;
    FAIL_TO_PASS: string[];
    PASS_TO_PASS: string[];
    changedTests: Array<{ st: string; path: string }>;
    hasBrowserTests: boolean;
  };
  config: {
    specFile: string;
    bootCmd: string;
    installCmd: string;
  };
}
