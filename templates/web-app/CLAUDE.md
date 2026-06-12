# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Source of truth

[`mission-control/product_spec.md`](./mission-control/product_spec.md) defines what this app is and how it
should behave. [`mission-control/roadmap.md`](./mission-control/roadmap.md) lists the next slices in order.
[`mission-control/testing-guidelines.md`](./mission-control/testing-guidelines.md) defines how we write and
review tests.

**Working with the spec:**
- New features start as a brainstorm with the user and land in the spec **before** implementation.
- When iterating on the spec, look at it as a whole. If sections feel awkwardly split, redundant, or could
  be reorganized to make the next change easier, **propose a restructure to the user**. The spec should be
  refactored intentionally over time, not frozen in its starting shape.
- When implementation and spec disagree, **flag the gap as an open question for the user to resolve** — do
  not silently pick which one to update.
- The spec owns *what* the product does and the *why* behind decisions. Implementation specifics live in
  code; reference them from the spec only when the wire shape or user-visible contract depends on them.

**Working with the roadmap:**
- When the user parks an idea ("we may want X later", "park this"), capture it in `roadmap.md` along with
  the **context of the discussion** (why it came up, what the trade-off was). Don't write a one-line title
  alone — future-you needs the reasoning.
- Treat `roadmap.md` as a living document, not a backlog of tickets. Re-order, merge, or remove items as
  the product evolves.

## Implementation phasing

- Work in **vertical slices**. Each phase ends with something runnable end-to-end, however thin. Stub what
  you don't have yet, then substitute.
- **Run all phases to completion without interrupting the user.** Only stop in two cases:
  1. All phases are done and the work is ready for review.
  2. Genuinely stuck — cannot make further progress without input.
- **Open questions, uncertainty, or design wobbles are NOT a reason to stop.** Make a reasonable choice,
  note it, and keep going. The user runs review agents at the end and resolves these together.
- No "checkpoint" / "tag" / "sign-off" phases — those happen when the user decides.

## Testing

See [`mission-control/testing-guidelines.md`](./mission-control/testing-guidelines.md).

## Extraction conventions

This repo is structured so that each spec-driven commit can be automatically extracted into a
SWE-Bench task by `aaiforge extract`. To keep extraction working:

- **`extraction.json`** declares the boot command, spec file path, and test tier directories.
  Keep it in sync if you move or rename any of these.
- **Test tiers:** API tests (`tests/api/`) are the only extraction-eligible tier -- they must be
  black-box (never `import` from `src/`), since they become the graded verifier. Unit tests
  (`tests/unit/`) and UI tests (`tests/ui/`) are repo-local: dev-only, may import internals, and
  are never graded. If you want UI behavior graded, assert it black-box at the HTTP layer (e.g.
  check the served HTML in an API test).
- **`tests/api/boot.ts`** starts the server on a dynamic port and waits for `/api/health` to
  respond. All API tests use it via `startServer()`.
- **Determinism:** implementation code in `src/` must not use `Date.now()`, `Math.random()`,
  `crypto.randomUUID()`, `performance.now()`, or similar nondeterministic calls.
- Run `aaiforge verify` to check all of the above before extracting.
- **`verify:repo`** (the npm script) runs `bun test` -- it checks that tests pass. It is
  separate from `aaiforge verify`, which is a structural check for extraction conventions.
