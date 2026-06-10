# aaiforge — Product Spec

The single source of truth for what aaiforge is and how it behaves.

## 1. Purpose

aaiforge lets engineers build real products while their normal, spec-driven commits automatically
become fair, solvable, validation-passing benchmark tasks (SWE-Bench Licensed format).

## 2. Glossary

- **Product repo** — a convention-following web app (1 backend + 1 frontend) that aaiforge scaffolds.
- **Convention** — a repo-level discipline (spec-first, black-box tests, determinism, etc.) that makes
  every commit extractable.
- **Task** — the generated SWE-Bench-Licensed benchmark artifact.

## 3. CLI

### `create web-app <name> [dest]`
Scaffold a new product repo. Sets the project name, initializes git, and prints the next steps.
Exits 1 if the target already exists; exits 2 on bad arguments.

### `extract <repo> <commit>`
Extract one commit of a product repo into a SWE-Bench task. Extraction is fully deterministic and
LLM-free. Exits non-zero if extraction fails (e.g. no tests go red→green for that commit).

### `verify <repo>`
Check that a product repo conforms to the conventions. Intended for the product repo's own pre-commit
hooks and CI. Verifies that tests are black-box, implementation is deterministic, the manifest is
valid, and each feature commit includes a corresponding test change. Exits 0 on pass, 1 on failure
with diagnostic output.

## 4. Conventions

The scaffolder produces repos that follow these; `verify` enforces them; `extract` relies on them.

1. **Spec-first.** The spec defines exact, deterministic behavior and must be updated in the same
   commit as the implementation.
2. **Black-box tests.** Extraction-eligible tests talk to the product through its external surface
   (HTTP or rendered UI) and never import implementation internals. This makes the verifier fair to
   any correct implementation.
3. **Determinism.** No nondeterministic calls in implementation code. Numeric outputs use fixed
   precision declared in the spec.
4. **Uniform boot + health.** One declared start command and one health endpoint
   (`GET /api/health → 200 {ok:true}`).
5. **Atomic, always-green commits.** One feature per commit; tests green before and after.
6. **Manifest.** Each repo declares its boot command, spec file, and test tiers in a manifest —
   no additional configuration needed.
7. **Test tiers.** Three tiers: black-box HTTP (extraction-eligible), black-box browser
   (extraction-eligible), and internal unit tests (never used as task verifiers).

## 5. Provenance

Model-visible content (implementation code, spec, UI) must be authored with approved tools
(Avocado/MetaCode or by hand). Third-party LLM-generated content in agent-visible files is
prohibited. Claude/GPT may help with tests, tooling, and aaiforge itself.
