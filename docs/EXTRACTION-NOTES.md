# Baseline extraction — friction log (Arm A)

Source: `hackemma` @ commit `5952791` ("Add player-selectable Model"), parent `2816a7c`.
Design under test: **in-place-spec** (env = repo@parent + spec hunk) + **reuse behavioral tests** verbatim.
LLM synthesis used in this run: **zero**. Everything below is deterministic git + globs + templates.

## What worked (validated empirically)

- **Leak-free env by construction.** After `git archive parent | tar -x` + `git apply spec.patch`:
  new spec text present; `getAvailableProfiles` (solution) absent; `models-endpoint.test.ts` (verifier) absent.
- **Instruction needs no LLM.** Generic template + section pointers (§2/§3/§4/§5) parsed deterministically
  from the spec patch `@@` hunk headers.
- **Reused verifier goes red→green.** `models-endpoint.test.ts`: 4 fail @ parent → 5 pass @ oracle.
  Full server suite: **195/195 pass @ oracle**, hermetic with `SKIP_LLM_TESTS=1` (stub seam).
- **Artifacts separate by path glob.** spec = `mission-control/`, solution = `server/src web/src *package.json`,
  verifier = `server/tests web/tests`. Clean for this repo.

## Gaps surfaced (prioritized)

- **G1 — Dependency install / offline (infra).** Solution adds `dotenv` to package.json, so the env image
  must `npm install`. Offline I copied node_modules from the live repo. Real pipeline must bake deps into the
  image AND handle that the *solution itself changes deps* (pre-install a superset, or allow install at solve).
- **G2 — Behavioral vs wire-coupled tests (extraction OR repo).** I reused the *whole* test patch; it passed only
  because the oracle IS the design those unit tests assume (`llm-config.test.ts`, `sessions.test.ts` assert
  `getAvailableProfiles`, profile shape). A different-but-valid agent solution would fail them → false negatives.
  Need to split behavioral (drives HTTP/public surface) from wire-coupled (imports internal `src/` modules) and
  grade only behavioral. No automation does this yet.
- **G3 — Spec↔test contract gap (the core balance seam).** Reused tests pin wire shape the spec deliberately omits
  (`{available:[{id,displayName}], default}`, `409`). Agent reading only the spec can't guess `displayName`/key names.
  Fix: tighten spec (repo side) OR lift a minimal observable contract into instruction (extraction side).
- **G4 — UI/e2e verifier infra (infra).** Commit's web tests are Playwright (browser). Validated server suite only.
  Full-stack coverage of §4 (selector UI) needs a browser in the verifier image → cost. Else scope verifier to API.
- **G5 — Coarse section pointer (repo side, low burden).** "§3 was rewritten" hands the agent the whole section
  (which also holds unrelated system-prompt/tools text). Sub-section slugs would sharpen scope.
- **G6 — Path-role globs are repo-shaped (per-repo adapter).** Dropping README/styles.css worked via globs, but the
  globs encode hackemma's layout. The per-repo harness adapter must declare path roles (spec / src / tests / docs).

## Balance read
- Pure infra cost, independent of repo: **G1, G4**.
- Cut by small repo-side conventions (Arm B candidates): **G2, G3, G5, G6**.

## Calibration result (Avocado via codimango metacode, k=5)

- **Tooling:** required `codimango update` 0.33.0 → 0.39.6 to fix the metacode credential bridge
  (agent's opencode config reads `META_API_KEY`; 0.33.0 didn't bridge `LLAMA_API_KEY`→`META_API_KEY`,
  causing 401 invalid_api_key on every trial — key/task/network all independently verified good).
- **Oracle:** Mean 1.000 (task + codimango wiring valid).
- **Avocado pass@5 = 0/5** (5/5 completed, 0 errors, real trajectories ~380 lines / 20+ tool calls).
- **Failure breakdown (36 failed / 159 passed):** 24/36 in `unit/llm-config` = wire-coupled internal-API
  assertions (G2) the spec never implies; remainder behavioral but several pin exact wire shape (G3:
  `409 model_locked`, `displayName`, `400-not-a-string`). Agent edited all relevant files
  (llm-config/app/sessions + web) — it built a working, differently-structured feature that the
  verbatim suite rejected.
- **Conclusion:** 0/5 is substantially a verifier-fairness artifact, not raw difficulty. Motivates Arm B:
  behavioral-only verifier (drop internal-API units, relax exact-wire-shape to spec's "distinguishable").

## Arm B result — behavioral verifier + spec-stated contract (Avocado k=5)

Built `extracted-task-armB/`: lifted the observable wire contract into the spec (§5: GET /api/models
shape, x-session-id continuity, 409 model_locked, 400 invalid) and dropped the internal-API unit tests
(verifier = 4 integration files, 58 tests). Oracle = 1.000 (verifier valid).

- **Avocado pass@5 = 0/5 (binary)** — hypothesis "fairness flips it" NOT confirmed.
- **BUT behavioral pass fraction per trial: 50, 48, 49, 54, 51 / 58 → mean ≈ 0.868.** Dropping the
  internal-API units recovered ~28 of the original 36 failures. The agent builds a mostly-correct feature.
- **Residual 8 failures split two ways:**
  - *Genuine spec-compliance bugs (real signal):* default model returned `avocado` where spec says `opus`
    when LLAMA unset (`['avocado'] vs ['opus']`); missing `x-session-id` header.
  - *Residual G3 wire-coupling (still unfair):* exact error strings/shapes — `'model must be a string'`
    vs test's `'unknown model'`; `{error:'session won', …}` exact object shape; chat response must echo `model`.

### Two headline pipeline implications
1. **Reward must be fractional (test-pass-fraction), not all-or-nothing.** Binary throws away a mean-0.87
   gradient. (team-aai rubric flags all-or-nothing as an anti-pattern.) This is the highest-leverage change.
2. **Even "integration" tests carry residual wire coupling** (error strings, response fields, x-session-id),
   so a faithful verifier needs black-box HTTP framing AND the spec must pin the observable contract — OR the
   reward must tolerate incidental-assertion misses. Some residual failures ARE genuine bugs → the task also
   has real difficulty signal; it is not a pure verifier artifact.

## Opus vs Avocado comparison (k=5 each)
- Arm A (verbatim): Avocado 0/5 ~159/195 | Opus 0/5 ~155/195 → model-independent (verifier artifact).
- Arm B (behavioral): Avocado 0/5 mean 0.87 | Opus 0/5 mean 0.82 → comparable; **both models fail the SAME ~9
  contract tests** (/api/models default+shape, 409 model_locked needs x-session-id, response echoes model, 400 codes).
- **Conclusion: residual failures are MODEL-INDEPENDENT → unstated-contract, NOT capability.** Stronger model
  (Opus) does not close the gap. Priority lever = lift observable contract from tests into instruction; decomposition
  (server-only / micro-task) shrinks scope but won't fix contract failures.

## Arm C — micro /api/models, black-box verifier, contract-in-instruction (BREAKTHROUGH)
Task: single GET /api/models endpoint. Env=pure parent (no spec hunk; instruction carries the contract).
Verifier=black-box: boots the REAL server in HACKEMMA_BACKEND=stub under 2 env configs, curls /api/models,
asserts shape+default. Zero source imports, no LLM, no browser. Oracle=1.000.
- **Avocado pass@5 = 5/5 (all reward 1).** Opus = 4/5 (1 infra-errored trial).
- Avocado trajectory: explore conventions → 1 edit to app.ts (inline modelsResponse computed at boot) →
  self-verified with its own supertest script → full suite green → cleanup. ~21 tool calls.
- KEY: Avocado's solution is structurally different from the oracle (inline object vs getAvailableProfiles/
  buildModel). It would score 0 on Arm A (unit tests demand those symbols) but scores 1 on Arm C's black-box.
  **Same model+quality; verifier design + stated contract is the entire 0/5→5/5 difference. Not capability.**

## Consolidated results (Avocado unless noted)
| Arm | verifier | scope | reward | mean frac |
| A   | reused full suite (incl. name-coupled units) | full feature | 0/5 (Opus 0/5 too) | ~0.81 |
| B   | reused integration (drops units), spec-tightened | full feature | 0/5 (Opus 0/5) | ~0.87 |
| C   | black-box HTTP, stub mode, contract-in-instruction | micro (1 endpoint) | **5/5** (Opus 4/5) | 1.0 |
Conclusion: a fair (black-box, name-decoupled) + fully-contract-stated + appropriately-scoped task is
solvable to binary-1. Binary reward is compatible with extraction IF the verifier is black-box and the
contract is lifted from tests into the instruction.

## Ideal-repo proof: ai-provenance (purpose-built "task compiler")
Built /Users/xiaomengz/Projects/ai-provenance — a deterministic AI-text scorer (TS, in-memory HTTP,
zero runtime deps). Conventions (CONVENTIONS.md): spec-first product_spec + openapi contract; black-box
contract tests that NEVER import src (lint-enforced); determinism; uniform boot+/health; extraction.json
manifest; atomic always-green commits; two test tiers (contract=extraction-eligible, unit=repo-only).
- base commit a072c39 (repetition+cliche signals); feature commit 69517f9 (spec-first: add burstiness).
- Extracted 69517f9 -> native SWE-Bench Pro task (swe-ai-provenance-burstiness): base_commit=parent,
  patch=src diff, test_patch=new contract test, FAIL_TO_PASS=4 burstiness tests, PASS_TO_PASS=6 base tests.
  Verifier = the repo's OWN import-free contract tests run via node --test TAP -> output.json (native,
  reused VERBATIM — no transform needed because the no-src-import convention made them fair already).
- Results: Oracle reward 1 (10/10). **Avocado pass@5 = 5/5.** Baseline-verification SKIPPED (proper
  test_patch present -> treated as real swebench-pro task; the earlier baseline friction is gone).
- Caveat: 5/5 = too easy for Avocado (good for proving the pipeline; for training value, use harder
  roadmap items). The point proven: a repo designed with the conventions yields fair+solvable+native
  tasks with ZERO per-feature extraction friction.

## Two-tier (HTTP + UI) extraction from ai-provenance-app (Bun fullstack)
Repo: /Users/xiaomengz/Projects/ai-provenance-app (Bun: Bun.serve UI + /api; product_spec with §6 user flow +
UI handles; two contract tiers; happy-dom local + Playwright browser/CI; verify:repo gate).
Feature commit aba04d5 "feat: add burstiness (HTTP + UI)" (parent aca9c65).
Extractor: extract-app.mjs (two-tier aware, deterministic, ZERO LLM). Derived backend f2p/p2p by RUNNING
`bun test tests/contract` at base+injected (red->green); derived UI f2p/p2p from the diff (added .browser.test
= f2p) since chromium can't run in the macOS sandbox.
Generated task: swe-app-burstiness (Dockerfile oven/bun + `bunx playwright install --with-deps chromium`;
test.sh runs `BROWSER=1 bun test tests/contract tests/ui` -> grade.ts parses (pass)/(fail) -> output.json).
- **Oracle: reward 1** (Mean 1.000, 2:47). Real-browser Playwright tests RAN in the Linux container
  (analyze 135ms, burstiness 119ms) -> all 14 tests pass, 10/10 required.
- **Avocado pass@5 = 5/5.** Agent implemented burstiness across HTTP+UI; both tiers graded green.
- KEY: chromium-in-docker works in codimango's Linux containers (--no-sandbox); the macOS sandbox blocked it
  LOCALLY only. UI tier graded black-box by role/testid (Playwright). AI used in transformation = ZERO.
- Caveat: 5/5 = too easy (pipeline proof; harder features needed for training value). Local UI red->green
  derivation needs a Linux/CI runner (sandbox blocks chromium) — backend tier derived locally fine.
