# Roadmap — ordered next slices
1. **MVP showcase:** one scaffolded repo → one extracted task that passes ALL SWE-Bench Licensed validations
   (oracle 1, calibration MIXED, review-task Accept, contamination LOW, README + canary + pinned deps).
2. Consolidate `extractor/extract.mjs` (merge two-tier + node paths).
3. Derive the backend + UI contract in the extractor from the implementation (execution-recording or
   typed-schema introspection) instead of hand-authoring a separate contract file.
4. Coverage gate in `extract --check` (instrument the SUT via NODE_V8_COVERAGE; diff-cover the gold patch
   with the contract-tier tests only).
5. More templates (CLI tool, API-only) beyond web-app.
