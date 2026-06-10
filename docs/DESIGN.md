# Spec-to-RL Pipeline — Design & Findings Reference

*Auto-extracting fair, solvable RL/SWE-Bench tasks from spec-driven product commits, with (near) zero
LLM in the transformation. Consolidated reference for the work across `ai-provenance`,
`ai-provenance-app`, and `tbench-playground`. Raw chronological log: `EXTRACTION-NOTES.md`.*

Last updated: 2026-06-10.

---

## 1. Problem & vision

Hand-authored T-Bench "toy" tasks are one-shot, build-from-scratch, and low-realism. We want engineers
to **build whatever they want**, and have infrastructure **automatically extract RL training tasks** from
that real work — so data generation rides on normal product development instead of bespoke task authoring.

The enabling observation: in spec-driven repos, every feature lands as an **atomic commit** containing the
**product-spec change + implementation + tests**. That commit already holds everything a task needs.

---

## 2. Core thesis — a commit *is* a task

A single atomic commit `C` (parent `P`) carries three roles; extraction separates them and hides two from
the agent:

| In the commit | Role | Given to agent? |
|---|---|---|
| product-spec change (+ contract) | the **question** (WHAT) | ✅ (instruction) |
| `src` implementation | the **answer** | ❌ withheld (oracle) |
| tests | the **grader** | ❌ withheld (verifier, injected at grade time) |

- `base_commit = P` (the repo *with prior features* but *without this one*). "Re-implement" = implement the
  feature delta on top of existing code — real engineering, not a rebuild.
- The spec change is applied **in place** so the agent reads the new requirement (WHAT) but not the code/tests.
- Grading is **red→green**: the new tests fail at `P`, pass on the gold patch (FAIL_TO_PASS); existing tests
  stay green (PASS_TO_PASS = regression guard). Reward is **binary** (all required pass, or 0).

**Your git history becomes a stream of ready-made RL tasks.**

---

## 3. The transformation (deterministic, no LLM)

For a conventions-following repo, `commit → SWE-Bench task` is a pure compile:

| Task artifact | Source | Mechanism |
|---|---|---|
| `environment/` (repo@P + spec hunk) | `git archive P` + apply spec diff | git |
| `base_commit`, `patch` (gold), `test_patch` | `git diff P C` by path role | git |
| FAIL_TO_PASS / PASS_TO_PASS | run tests at base+injected vs head | test execution (red→green) |
| `instruction.md` | template + changed §sections | template |
| Dockerfile / test.sh / solve.sh | templates + `extraction.json` | template |

The **only** irreducible LLM in the whole loop is the **model being trained/calibrated** (it attempts the
task; difficulty only exists relative to a model). The transformation itself uses no model.

Implemented extractors (in `tbench-playground/`):
- `extract.mjs` — single-tier (HTTP), node repo. Has a `--check` drift-gate mode.
- `extract-app.mjs` — two-tier (HTTP + browser UI), Bun repo.

---

## 4. The "task compiler" repo — conventions

Design the repo so every commit compiles to a fair task. Conventions (each removes a failure mode we hit):

1. **Spec-first** — `product_spec.md` (intent + **exact deterministic formulas**, never "do X well"),
   changed before/with the implementation.
2. **Black-box tests only** — verifiers talk to the product through its **external surface**, never
   `import` from `src/`. → fair to any implementation (this was the #1 cause of unfair 0/5s).
3. **Determinism** — no clock/rng/network in logic; fixed numeric rounding; nondeterminism behind a config
   seam (e.g. `HACKEMMA_BACKEND=stub`, `PROVENANCE_DETERMINISTIC=1`).
4. **Uniform boot + health** — one start command, one `/health`.
5. **Atomic, always-green commits** — one feature each; any parent is a valid `base_commit`.
6. **Extraction manifest** (`extraction.json`) — declares boot cmd, health path, contract + spec files,
   test tiers → zero-config extraction.
7. **Test tiers** — `tests/contract` (extraction-eligible, black-box) vs `tests/unit` (internal, never a
   verifier).

Drift prevention (so the repo stays extractable as it evolves) — defense in depth:
- **Layer 1 (soft):** `CLAUDE.md` authoring guide.
- **Layer 2 (deterministic lints):** manifest validity, determinism ban-list, contract↔test coverage,
  commit-shape (feat/fix needs a test).
- **Layer 3 (keystone):** `extract:check` runs the extractor in `--check` on every feat/fix commit and
  fails if it doesn't yield a red→green task. *The task generator is also the drift detector.*
- (advisory) an LLM reviewer for spec prose not covered by tests.

---

## 5. Key findings (empirical)

1. **Verifier fairness is everything.** Reusing the commit's tests verbatim fails fair solutions when those
   tests assert *internal names* (Arm A: Avocado AND Opus both 0/5 on hackemma, ~the same ~40 failures →
   **model-independent → it's the verifier, not capability**). Fix: black-box tests (no `src` imports).
2. **Binary reward is unforgiving.** Mean pass-fraction 0.87 still scores 0/5. So the verifier must be a set
   a correct-but-different impl passes 100% — i.e. black-box + fully-stated contract. Fractional reward was
   ruled out (training uses 0/1).
3. **Unstated contract vs genuine bug.** Residual failures split ~50% unstated-contract (spec can't state a
   black-box wire shape) + stated-but-missed + a little genuine ambiguity (also model-independent).
4. **Contract comes from the tests, not hand-authoring.** Lift the observable contract (endpoint shapes,
   status codes, headers, fields) from the tests into the instruction — leak-free, consistent by construction.
   Even better: design the repo so contract tests are import-free → reused **verbatim**, no transform needed.
5. **SWE-Bench Pro fits better than T-Bench** for this. Its native schema (`base_commit`/`patch`/`test_patch`/
   FAIL_TO_PASS/PASS_TO_PASS) *is* our extraction; the Licensed variant (private repo via `.git.tar.zst`,
   offline) is the path for private repos — and its **preferred** path is literally "extract from commit
   history." Private repos = contamination-free advantage.
6. **UI as contract.** The UI's "OpenAPI" is the **accessibility tree + declared `data-testid` handles**.
   Test black-box with Playwright by role/name/test-id (not component internals); capture
   `accessibility.snapshot()` as the derivable, semantic, machine-readable UI state. Contract **semantics**
   (text/values/roles), not aesthetics (pixels are out of the deterministic contract).
7. **Chromium-in-Docker works** in codimango's Linux containers (`--no-sandbox`); only the local macOS
   sandbox blocks it. So UI-tier tasks are gradeable where it matters.
8. **Contract is derivable, not authored** (open decision §7): OpenAPI is reproducible from the
   implementation (execution-recording / AST+types). Hand-authoring it in the repo is redundant + a drift
   risk. Derive the *shape* (not exact values — that would leak test answers).

---

## 6. Artifacts & results

**Repos**
- `ai-provenance` — node:http reference (0 runtime deps). Commits: base → feat(burstiness) → chore(gates).
  Has the full convention gates (`CLAUDE.md`, lint scripts, `verify:repo`, pre-commit).
- `ai-provenance-app` — Bun fullstack (UI + `/api`). Commits: base → feat(burstiness, HTTP+UI). Two-tier
  conventions; happy-dom local + Playwright browser/CI; product_spec has a §6 **user flow** + UI handles.

**Generated tasks (in `tbench-playground/`)**
- `swe-extracted-armC` (hackemma micro `/api/models`, black-box) — oracle 1, **Avocado 5/5**.
- `swe-ai-provenance-burstiness` (node, native swebench) — oracle 1, **Avocado 5/5**.
- `swe-extracted-auto` (node, produced by `extract.mjs`) — oracle 1.
- `swe-app-burstiness` (Bun two-tier, produced by `extract-app.mjs`) — **oracle 1**, real-browser tests ran
  in-container, **Avocado 5/5**.

**Headline:** a single atomic commit in a conventions-following repo compiled — with **no AI** — into a fair,
oracle-valid, Avocado-solvable SWE-Bench task whose verifier exercises both the HTTP API and the real
rendered UI.

**Calibration caveat:** all runs are 5/5 = too easy for Avocado (great for proving the pipeline; for real
training value, author *harder* features so results land mixed, ~1–4 of 5).

---

## 7. Open decisions / next steps

1. **Derive OpenAPI in the transformer; remove `openapi.yaml` from the repo** (recommended). Single source
   of truth = code; no drift; less authoring. Caveats: derive *shape* not exact values (leakage); scope =
   tested surface; keep `product_spec` for *intent/logic*, derive the *wire shape*. (Same logic slims
   `product_spec` §7 prose.)
2. **Harder features** to get a real difficulty signal off 5/5.
3. **Generalize the extractor** (merge `extract.mjs` + `extract-app.mjs`; emit browser-enabled verifier
   image when a UI tier exists; bun-test reporter parsing).
4. **CI enforcement** of `verify:repo` + nightly Docker oracle.
5. **Local UI red→green** needs a Linux/CI runner (macOS sandbox blocks Chromium); backend tier derives
   locally fine.

---

## 8. What stays human vs machine vs model

- **Human (normal dev):** product_spec intent + formulas, the code, the test scenarios. (Provenance: author
  with Avocado/MetaCode or by hand, not Claude/GPT/Gemini, since `src`/spec/UI become agent-visible.)
- **Machine (transformer, no LLM):** patches, base_commit, red→green-derived FAIL/PASS, contract derivation,
  scaffolding, drift gate.
- **Model (downstream):** the agent attempting the task + calibration runs.
