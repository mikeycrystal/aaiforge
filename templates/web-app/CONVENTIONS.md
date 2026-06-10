# Conventions — fullstack task compiler (Bun: UI + HTTP API)

Every feature/bugfix commit must stay auto-extractable into a fair SWE-Bench task across **two contract
tiers**. `bun run verify:repo` is the gate.

## Two contract tiers
- **Backend (HTTP):** contract = `openapi.yaml`; verifier = `tests/contract/*` (black-box `fetch`, boot the
  real server, **no `src` imports**). Most scoring/logic features live here — cheap, deterministic.
- **Frontend (UI):** contract = user-flow (`product_spec.md` §6) + **accessibility roles/names + declared
  `data-testid` handles**; verifier = `tests/ui/*.browser.test.ts` (Playwright, real browser, black-box by
  role/test-id, **no `src` imports**). `accessibility.snapshot()` is the machine-readable UI contract —
  derivable by recording the reference, not hand-authored.

> Local note: `tests/ui/*.ui.test.ts` (happy-dom) is a fast local stand-in and MAY import the client entry;
> it is **not** the extraction verifier. The extraction-eligible UI verifier is the Playwright `*.browser.test.ts`,
> which is import-free. (Chromium needs a real container/CI; some local sandboxes block it.)

## Rules (enforced by `bun run lint`)
1. **Spec first** — `product_spec.md` (intent + exact formulas) and `openapi.yaml` change in the same commit.
2. **Black-box** — contract & browser tests never import `src/` (fair to any implementation).
3. **Determinism** — no clock/rng in `src/`; fixed rounding.
4. **Semantic UI** — controls expose ARIA roles + accessible names + the `data-testid` handles in §6, so the
   UI contract is machine-readable/derivable.
5. **Atomic, green commits** — one feature per commit; `verify:repo` green (any parent is a valid base_commit).
6. **Tiers** — `tests/contract` (HTTP), `tests/ui` (UI), `tests/unit` (internal, never a verifier).

## Provenance
Author with Avocado/MetaCode or by hand — not Claude/GPT/Gemini — since `src/`, spec, and UI become visible
to the model-under-test in extracted tasks.
