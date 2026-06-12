# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Source of truth

[`mission-control/product_spec.md`](./mission-control/product_spec.md) defines what aaiforge is and how it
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

### Product spec structure

`mission-control/product_spec.md` is written as a contract for the person *using* the tool. Structure:
**Purpose → Glossary → Capabilities → User Flows → Exit codes → Out of scope.**

- **Capabilities** — what the tool does, each as a concrete contract: **Input → Steps → Output**.
  Enumerate the output *artifacts* exactly (the scaffolded repo's file tree, the generated task's
  directory contents) — they are what consumers build on, so be specific, not vague.
- **User Flows** — the CLI surface: for each goal, the exact command with its arguments, options, and
  defaults, what the user sees, and corner cases. Natural language wrapped around a precise command
  contract.
- **Spec owns *what*, code owns *how*.** For a CLI tool the command names, flags, exit codes, and the
  *shapes* of produced artifacts are user-facing and belong in the spec; the engine internals
  (git-diff mechanics, file classification, how artifacts are assembled) do not.
- **Keep it current.** The spec describes what is implemented today; let the spec lead the design,
  then implement. Land the spec change and the code that satisfies it **in the same commit** so they
  never silently diverge — this is about the spec leading the design, not a separate spec-first commit.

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
