# Testing Guidelines

> **Scope:** these guidelines apply to developing the aaiforge tool itself (the CLI, extractor,
> and their tests). For testing guidelines in scaffolded product repos, see the template's
> `mission-control/testing-guidelines.md`.

How we write tests in aaiforge. Walk through the checklist before merging.

## Tiers

Use the lowest tier that proves the behavior.

| Tier | What's real | What's faked | When to use |
|---|---|---|---|
| **Unit** | The module under test | Everything else | Pure logic: path classification, bun-test-output parsing, config merging |
| **Integration** | CLI invoked as a subprocess, real filesystem | No external repos | `create` scaffolds correctly, `generate` produces the right artifacts and the critical/warning outcomes |
| **E2E** | Full `create` → `generate` → codimango oracle | Real Docker, real product repo | Proves the generated task is valid. Heavy; run in CI/nightly, not pre-commit |

## Naming

Test names describe behavior, not the function being tested.
- ✅ `"scaffolds a new repo with expected files"`
- ❌ `"test create function"`

## Anti-patterns

| # | Anti-pattern | Fix |
|---|---|---|
| 1 | Wall-clock waits (`setTimeout`, `sleep(N)`) | Await the actual signal / promise |
| 2 | Hardcoded paths | Use `os.tmpdir()`, relative paths |
| 3 | Substring assertions on free-form text | Assert on structured output / side effects |
| 4 | Permissive assertions (`not.toThrow()` as only assert) | Assert on observable state |
| 5 | Test order dependence | Self-contained setup; clean up in `afterAll` |
| 6 | Mocking internals at integration/e2e tier | Either write it as a unit test or use the real module |
| 7 | Swallowed errors (`try {} catch {}`) | Re-throw with context or assert on the error |
| 8 | Bumped timeouts to mask flakes | Diagnose root cause |

## Pre-merge checklist

- [ ] Picked the lowest tier that proves the behavior.
- [ ] One behavior per test.
- [ ] Test name describes behavior, not implementation.
- [ ] Asserts on structured output / side effects, not free-form text.
- [ ] No timeout bumped to mask a flake.
- [ ] Clean up temp dirs in `afterAll`.
