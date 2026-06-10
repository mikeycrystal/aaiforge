# aaiforge — Product Spec

The single source of truth for what aaiforge is and how it behaves. When implementation drifts from
this spec, update one or the other — never let them diverge silently.

## 1. Purpose

Let any engineer build real products while their normal, spec-driven commits automatically become
fair, solvable, validation-passing benchmark tasks (SWE-Bench Licensed format). aaiforge owns the
**conventions** that make this possible and ships the scaffolder, the verifier, and the extractor —
so they share one set of rules and can never drift apart.

The enabling insight: in a convention-following repo, every **atomic feature commit** contains
(a) the spec change (the *what*), (b) the implementation (the *answer*), and (c) the tests (the
*grader*). The extractor separates these three roles and hides (b) and (c) from the model — so
the commit *is* a ready-made task.

## 2. Glossary

- **Product repo** — a convention-following app a user builds. Today: a Bun web app (1 backend +
  1 frontend) scaffolded from `templates/web-app`.
- **Template** — the convention skeleton `create` scaffolds a product repo from.
- **Convention** — a repo-level discipline (spec-first, black-box tests, determinism, …) that
  makes every commit extractable. Listed in §4.
- **Extractor** — the deterministic, LLM-free pipeline that turns one product-repo commit into a
  SWE-Bench task. Lives in `extractor/`.
- **Task** — the generated SWE-Bench-Licensed artifact: `base_commit` + `patch` (gold) +
  `test_patch` + `FAIL_TO_PASS` + `PASS_TO_PASS` + `instruction.md` + Dockerfile.
- **Verify** — check that a product repo conforms to the conventions (so extraction won't fail).

## 3. CLI

Three modes. All invoked via `bun cli/aaiforge.ts <mode>`.

### `create web-app <name> [dest]`
Scaffold a new product repo from `templates/web-app` into `<dest>/<name>` (default dest = cwd).
- Copies the template verbatim.
- Substitutes `<name>` into `package.json`.
- Runs `git init`.
- Prints the "next steps" line (`cd … && bun install && bun run verify:repo`).
- Exits 1 if the target already exists; exits 2 on bad args.

### `extract <repo> <commit>`
Run the extractor on one commit of a product repo. Emits a SWE-Bench task dir under `out/`.
- Reads `extraction.json` from the product repo for boot cmd, test tiers, spec file.
- Deterministic (no LLM): patches from `git diff`, FAIL_TO_PASS / PASS_TO_PASS derived by
  running the contract tests at the parent commit (red→green).
- Exits non-zero if extraction fails (e.g. no FAIL_TO_PASS tests).

### `verify <repo>`
Check that a product repo conforms to the conventions. Intended for the product repo's own
`verify:repo` script, pre-commit hooks, and CI.
- Reads `extraction.json` to discover test tiers, spec file, manifest fields.
- Checks: no `src/` imports in extraction-eligible tests; no nondeterministic calls in `src/`;
  manifest validity (declared paths exist, required fields present); commit-shape (a `feat:`/`fix:`
  commit that touches `src/` must also touch a contract or UI test).
- Exits 0 on pass, 1 on failure (with diagnostic output).

## 4. Conventions (the contract between scaffold, verify, and extract)

The scaffolder bakes these in; `verify` enforces them; `extract` relies on them. Each convention
removes a specific failure mode discovered empirically (see §4 rationale notes).

1. **Spec-first.** `mission-control/product_spec.md` defines exact, deterministic behavior and
   changes *before or with* the implementation, in the same commit. The spec owns the *what*; code
   owns the *how*.
2. **Black-box tests.** Extraction-eligible tests (`tests/contract/`, `tests/ui/*.browser.test.ts`)
   talk to the product through its **external surface** (HTTP / rendered UI) and **never `import`
   from `src/`**. This makes the verifier fair to any correct implementation — the #1 cause of
   unfair grading in early experiments was tests coupled to internal symbol names.
3. **Determinism.** No `Date.now()`, `Math.random()`, `new Date()`, or network calls in `src/`
   request handling. Numeric outputs rounded to fixed precision declared in the spec.
4. **Uniform boot + health.** One start command (declared in `extraction.json` `boot_cmd`) and one
   health endpoint (`/api/health → 200 {ok:true}`). Black-box tests and the extractor both use this
   to boot and probe the real server.
5. **Atomic, always-green commits.** One feature per commit; tests green before and after. Any
   parent commit is a valid `base_commit` for extraction.
6. **Extraction manifest.** `extraction.json` declares boot cmd, spec file, test tiers, install cmd.
   The extractor and verifier read it — no per-repo configuration needed.
7. **Test tiers.** Three directories with clear roles:
   - `tests/contract/` — HTTP-level black-box (extraction-eligible).
   - `tests/ui/` — browser-level black-box via Playwright (extraction-eligible). Local happy-dom
     stand-ins (`*.ui.test.ts`) are for dev convenience and may import the client entry.
   - `tests/unit/` — internal white-box (may import `src/`; **never** used as a task verifier).

### How extraction uses a commit

A single commit `C` with parent `P`:

| In the commit | Role | Given to the model? |
|---|---|---|
| `product_spec.md` change | the **question** (WHAT) | ✅ applied in-place at `P` |
| `src/` implementation | the **answer** | ❌ withheld (the gold patch / oracle) |
| `tests/contract/` + `tests/ui/` changes | the **grader** | ❌ withheld (injected at verify time) |

Grading is **red→green**: FAIL_TO_PASS = the new/changed tests (they fail at `P` because the
feature doesn't exist yet); PASS_TO_PASS = existing tests (regression guard). Reward is binary.

## 5. Template contents (`templates/web-app`)

What `create` produces — every file and its purpose:

| File | Purpose |
|---|---|
| `src/server.ts` | Bun + Elysia entry: typed API routes + serves the UI |
| `src/echo.ts` | Starter feature (pure function). Replace with your own. |
| `src/ui/index.html` | HTML shell with ARIA roles + `data-testid` handles (the UI contract surface) |
| `src/ui/app.ts` | Thin client JS (click → fetch → render results) |
| `tests/contract/boot.ts` | Shared helper: spawn the real server, poll `/api/health` |
| `tests/contract/echo.contract.test.ts` | Black-box HTTP test (drives via `fetch`, no `src/` imports) |
| `tests/ui/echo.browser.test.ts` | Black-box UI test (Playwright, role/testid; gated by `BROWSER=1`) |
| `tests/ui/echo.ui.test.ts` | Local happy-dom dev stand-in (fast; may import client entry) |
| `tests/unit/echo.unit.test.ts` | White-box unit test (imports `src/`; never extracted) |
| `mission-control/product_spec.md` | Starter spec (the echo feature). Replace with your own. |
| `mission-control/roadmap.md` | Your feature backlog (each item = a future extracted task) |
| `CLAUDE.md` | Authoring guide for coding agents working in this repo |
| `CONVENTIONS.md` | The 7 conventions (compact reference for contributors) |
| `extraction.json` | Manifest the extractor + verifier read |
| `package.json` | Scripts: `start`, `dev`, `test`, `verify:repo` |
| `tsconfig.json` | TypeScript config |
| `.gitignore` | Standard ignores |

## 6. Provenance

Content the model-under-test sees in an extracted task: `src/`, `product_spec.md`, `instruction.md`,
and the UI. Author these with **Avocado/MetaCode** or by hand — **not Claude, GPT, or Gemini** —
because 3P-LLM-generated tokens in agent-visible content violates training-data provenance rules.
Claude/GPT may help with tests, tooling, and aaiforge itself (none of which the model-under-test sees).
