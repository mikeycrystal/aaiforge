# CLAUDE.md — how to develop this repo so it stays extractable

This repo is a **task compiler**: every feature/bugfix commit must remain auto-extractable into a
fair SWE-Bench task. Follow these rules (full rationale in `CONVENTIONS.md`). Before committing,
`bun run verify:repo` must pass — that is the gate.

## When adding a feature / fixing a bug
1. **Spec first.** Update `mission-control/product_spec.md` (intent + the **exact deterministic
   formula**, never "do X well") **in the same commit** as the code.
2. **Add a contract test** under `tests/contract/` for the new behavior. Prefer **adding a new
   `*.contract.test.ts` file** rather than editing existing ones (keeps the commit additive, so the
   extractor cleanly derives FAIL_TO_PASS = your new tests, PASS_TO_PASS = the rest).
3. **Contract tests talk HTTP only — never `import` from `src/`.** Boot the server via
   `tests/contract/boot.ts` and `fetch`. (Enforced by `aaiforge verify`.)
4. **Stay deterministic.** No `Date.now()`, `Math.random()`, `new Date()`, or network in `src/`
   request handling. Round numeric outputs to fixed precision in the spec.
5. **Keep it green & atomic.** One feature per commit; `bun run verify:repo` green before commit
   (so every parent is a valid `base_commit`).
6. **Internal white-box tests** go in `tests/unit/` (may import `src/`). They are for repo quality
   and are **never** used as task verifiers.

## Provenance
Author features by hand or with **Avocado/MetaCode** — not Claude/GPT/Gemini — because `src/` and
the spec become visible to the model-under-test in extracted tasks (3P-LLM content is disallowed
there). Claude/GPT may help with tooling, tests, and this file.
