# Conventions

Rules every contributor must follow so each commit stays auto-extractable into a fair SWE-Bench task.

1. **Spec first** — update `mission-control/product_spec.md` before/with the code, in the same commit.
2. **Black-box tests** — `tests/contract/` and `tests/ui/*.browser.test.ts` hit the external surface only; never `import` from `src/`.
3. **Determinism** — no `Date.now()`, `Math.random()`, or network in `src/`. Fixed numeric rounding.
4. **Uniform boot** — `bun src/server.ts` + `GET /api/health → {ok:true}`.
5. **Atomic, green commits** — one feature per commit; tests green before and after.
6. **Manifest** — `extraction.json` declares boot cmd, spec file, test tiers.
7. **Test tiers** — `tests/contract/` (HTTP, extraction-eligible), `tests/ui/` (browser, extraction-eligible), `tests/unit/` (internal, never extracted).

**Provenance:** author `src/`, spec, and UI with Avocado/MetaCode or by hand — not Claude/GPT/Gemini (these become visible to the model-under-test).
