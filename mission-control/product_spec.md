# aaiforge — Product Spec

The single source of truth for what aaiforge is and how it behaves. aaiforge is a developer tool that
makes it easy to (1) **start** a product repository that is "built to generate training data," and
(2) **harvest** RL/SWE-Bench tasks from that repository's own commits — with no LLM in the harvest.

## 1. Purpose
Let any engineer build real products while their normal, spec-driven commits automatically become
fair, solvable, validation-passing benchmark tasks. aaiforge owns the **conventions** that make this
possible and ships both the scaffolder and the extractor so the two never drift apart.

## 2. Glossary
- **Product repo** — a convention-following app a user builds (today: a simple web app, 1 backend + 1 frontend).
- **Template** — the convention skeleton aaiforge scaffolds a new product repo from (`templates/web-app`).
- **Extractor** — the deterministic pipeline that turns one product-repo commit into a SWE-Bench task.
- **Task** — the generated SWE-Bench(-Licensed) artifact (base_commit + patch + test_patch + FAIL/PASS_TO_PASS).

## 3. Modes (the CLI)
- **`aaiforge create web-app <name>`** — scaffold a new product repo from `templates/web-app`, set up for success
  (mission-control, CLAUDE.md, test tiers, extraction.json, boot+/health, verify:repo gate, one hello-world feature).
- **`aaiforge extract <repo> <commit>`** — run the extractor: that commit → a SWE-Bench task under `out/`.

## 4. Conventions enforced (the contract between scaffold and extract)
The scaffolder bakes these in; the extractor relies on them. See a scaffolded repo's `CONVENTIONS.md`.
1. Spec-first (`mission-control/product_spec.md`, exact deterministic behavior).
2. Black-box tests only — verifiers hit the external surface, never `import src/`.
3. Determinism; uniform boot + `/health`; `extraction.json` manifest; atomic always-green commits;
   test tiers (`tests/contract`, `tests/ui`, `tests/unit`).

Because the same conventions define both modes, **anything `create` scaffolds is guaranteed extractable.**

## 5. Non-goals (for now)
- Not a general framework. One opinionated template (web app) to start; more later.
- No LLM in the extractor. (A model only ever *attempts/calibrates* a generated task, downstream.)

## 6. Design reference
Full design + findings: `docs/DESIGN.md`.
