// Shared types for the aaiforge extractor and CLI.

/** The shape of extraction.json — the manifest that configures a product repo for task extraction.
 *  Field names use snake_case to match the JSON file on disk. */
export interface ExtractionManifest {
  runtime: string;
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
