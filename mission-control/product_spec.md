# aaiforge — Product Spec

The single source of truth for what aaiforge is and how it behaves.

## 1. Purpose

aaiforge lets engineers build real products while their normal, spec-driven commits automatically
become fair, solvable, validation-passing benchmark tasks (SWE-Bench Licensed format).

## 2. Glossary

- **Product repo** — a convention-following web app (1 backend + 1 frontend) that aaiforge scaffolds.
- **Task** — the generated SWE-Bench-Licensed benchmark artifact.

## 3. Starting a new project

The user runs `aaiforge create web-app <name> [dest]`.

- A new product repo appears at `<dest>/<name>` (default dest = current directory), initialized with git.
- The repo contains a minimal runnable web app (backend health endpoint + static frontend page), a
  product spec, a roadmap, a testing-guidelines document, an authoring guide (`CLAUDE.md`), a manifest for the
  extractor, and an API test for the health endpoint.
- Every line in the generated repo is useful — there is no demo/example feature to delete.
- The user's next step is: install dependencies, run `verify:repo` to confirm everything is green,
  then start building features (spec-first).
- If the target directory already exists, the command fails (exit 1).
- If arguments are invalid, the command prints usage and exits (exit 2).

## 4. Extracting a task from a commit

The user runs `aaiforge extract <repo> <commit>`.

**Preconditions** (the conventions the product repo must follow):
- The spec defines exact, deterministic behavior and is updated in the same commit as the code.
- Extraction-eligible tests (the API tier) are black-box — they hit the external HTTP surface and
  never import implementation internals. The UI and unit tiers are repo-local (dev-only, never graded).
- Implementation code is deterministic (no random/clock/network calls).
- The repo has a uniform boot command and a health endpoint (`GET /api/health → 200 {ok:true}`).
- Each feature commit is atomic (one feature, tests green before and after).
- The repo declares its boot command, spec file, and test tiers in a manifest.

**What happens:**
- The extractor reads the manifest, diffs the commit against its parent, classifies files by role
  (spec, implementation, tests), and derives which tests go red→green for this commit.
- A complete SWE-Bench task directory is emitted: environment (repo at the parent + spec applied),
  instruction (derived from the spec change), gold patch (hidden), test patch (hidden, injected at
  grade time), grading lists (FAIL_TO_PASS, PASS_TO_PASS).
- The entire process is deterministic and uses no LLM.
- If the commit has no tests that go red→green, extraction fails (exit non-zero).

## 5. Verifying a repo is extractable

The user runs `aaiforge verify <repo>`.

- Defaults to the current directory if `<repo>` is omitted.
- Checks that the manifest is valid (declared paths exist, required fields present).
- Checks that extraction-eligible tests do not import implementation internals.
- Checks that implementation code has no nondeterministic calls.
- Checks that feature/fix commits include a corresponding test change.
  (Note: only the latest commit (`HEAD`) is checked for commit-shape; older commits are not audited.)
- Exits 0 on pass, 1 on failure with diagnostic output listing each violation.
- Intended for the product repo's own pre-commit hooks and CI.

**Note:** `verify:repo` (the npm script in scaffolded repos) runs `bun test` -- it verifies that
tests pass. `aaiforge verify` is a separate structural check that validates extraction conventions
(manifest, black-box tests, determinism, commit shape). Both should be green before extracting.

## 6. Exit codes

- `0` — success.
- `1` — runtime error (e.g. extraction failed, verify found violations, target already exists).
- `2` — usage error (bad/missing arguments).
