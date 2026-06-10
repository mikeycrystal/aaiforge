# Testing Guidelines

> **Scope:** these guidelines apply to developing a product repo scaffolded by aaiforge.
> They differ from the aaiforge tool's own testing-guidelines in tier names (API/UI vs
> Integration) and anti-pattern numbering to match product-repo conventions.

How we write tests in this app. Walk through the checklist before merging.

## Tiers

Use the lowest tier that proves the behavior.

| Tier | What's real | What's faked | When to use |
|---|---|---|---|
| **Unit** (`tests/unit/`) | The module under test | Everything else | Pure logic, single-module behavior. Most tests live here. |
| **API** (`tests/api/`) | Real server (booted via `boot.ts`) | Nothing — hits real HTTP | Cross-module behavior at the HTTP boundary. **Black-box only — never `import` from `src/`.** These are extraction-eligible. |
| **UI / Browser** (`tests/ui/*.browser.test.ts`) | Real browser (Playwright), real server | Nothing | UI flow, DOM structure. Gated by `BROWSER=1` (needs Chromium). **Black-box only.** Extraction-eligible. |
| **UI / Local** (`tests/ui/*.ui.test.ts`) | happy-dom, real server | Browser | Fast local stand-in for browser tests. May import client code. Not extraction-eligible. |

## Naming

Test names describe behavior, not the function being tested.
- ✅ `"health returns {ok:true}"`
- ❌ `"test health endpoint"`

## Anti-patterns

| # | Anti-pattern | Fix |
|---|---|---|
| 1 | Wall-clock waits | Await the actual signal / promise |
| 2 | Substring assertions on free-form text | Assert on structured output / side effects |
| 3 | Permissive assertions (`not.toThrow()` as only assert) | Assert on observable state |
| 4 | Test order dependence | Self-contained setup; reset state in `beforeEach` |
| 5 | Hardcoded ports/paths | Use dynamic ports, `os.tmpdir()` |
| 6 | Mocking internals at contract/e2e tier | Either write it as a unit test or use the real module |
| 7 | Swallowed errors (`try {} catch {}`) | Re-throw with context or assert on the error |
| 8 | Bumped timeouts to mask flakes | Diagnose root cause |

## Pre-merge checklist

- [ ] Picked the lowest tier that proves the behavior.
- [ ] One behavior per test.
- [ ] Test name describes behavior, not implementation.
- [ ] API + browser tests do NOT `import` from `src/`.
- [ ] Asserts on structured output, not free-form text.
- [ ] No timeout bumped to mask a flake.
