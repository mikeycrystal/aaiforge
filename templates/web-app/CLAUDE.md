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

### Product spec authoring

`mission-control/product_spec.md` is the single source of truth for product behavior, written from a user's perspective. Use this structure:

**1. Purpose**
What the product is, who it's for, in 1-3 sentences. No implementation details.

**2. Glossary**
Product terms with user-facing definitions only. No types, no JSON field names, no code identifiers.

**3. Capabilities**
What the product can do — backend functionality described in product language, not API docs.
- Each capability: what input it takes (user-facing constraints with rationale), what processing happens (described in natural language, not formulas), what output the user gets (meaning, not wire format)
- Name heuristics/algorithms and what they measure, not their coefficients or exact formulas — those live in code
- No endpoint paths, HTTP methods, JSON schemas, status codes, or framework names
- Example: "The app can report that it is running" — not `GET /api/health → 200 {ok: true}`

**4. User Flows**
How users accomplish goals — user stories, not UI wireframes.
- Each flow: user goal, steps in plain language, expected outcome, corner cases
- Describe what the user sees and does, not widget names, CSS classes, `data-testid`, or component hierarchy
- Flows reference capabilities by name (e.g. "the status comes from the Health capability, §3.1"), never redefine their I/O
- Corner cases that are user-visible belong here (empty input, invalid input, etc.) with what the user experiences

**Section boundaries & overlap rules:**
- **Capability vs Flow:** Capability = "what the backend can do, independent of how the user got there." Flow = "what a human does to trigger that capability and what they see." Flow references capability, never redefines it.
- **Spec vs Code:** Spec owns *what* and *why*. Code owns *how*, endpoint names, JSON shapes, component names, CSS, test IDs. Never duplicate API schemas, route paths, or UI implementation details in the spec. The machine-readable contract lives in `tests/api/` — the spec does not copy it.
- **Flow vs UI implementation:** Flows are user stories, not wireframes. No widget names, `data-testid`, or DOM structure. Describe user intent and observable outcomes.
- **Capability vs Algorithm detail:** Name the signal/heuristic and what it measures in natural language. Exact formulas, weights, thresholds, and tuning parameters live in code.
- **Overlap resolution — single source of truth:** If a fact appears in two sections, one must be normative and the other must reference it. Labels, value ranges, input limits — defined once in Capabilities, referenced (not redefined) in Flows. If changing a value requires editing two sections, the spec structure is wrong.
- **When adding a new input type** alongside an existing one: add/update the Capability input contract, add a new User Flow that references the same output contract. Output shape should stay stable across input types where possible.

**Style:**
- Write from the user's perspective. A non-engineer reading the spec should understand what the product does.
- Natural language, not API docs, not UI mockups.
- Be specific about user-visible behavior: exact labels, value ranges, input limits with rationale, error messages the user sees.
- Be deliberately vague about implementation: no endpoint names, no JSON, no framework choices, no component names.
- Corner cases must state what the user experiences, not what HTTP status is returned.

### Product spec self-check checklist

After any significant change to `mission-control/product_spec.md`, verify:

**Structure:**
- [ ] Spec has Purpose, Glossary, Capabilities, User Flows, Out of Scope — in that order
- [ ] Every user-facing capability is described in §Capabilities before any flow references it
- [ ] Every flow in §User Flows references a capability by section number, does not redefine its I/O

**Content boundaries:**
- [ ] No endpoint paths, HTTP methods, or API route names in the spec
- [ ] No JSON schemas, TypeScript types, or field names from code
- [ ] No React component names, CSS classes, `data-testid` attributes, or DOM structure
- [ ] No framework/library names (Elysia, React, Bun, etc.) unless user-visible
- [ ] Algorithm descriptions are in natural language — exact formulas/weights/thresholds live in code, not the spec
- [ ] UI flows describe user goals and observable outcomes, not widget-level interactions

**Single source of truth:**
- [ ] Labels, value ranges, input limits — defined exactly once (in Capabilities), referenced elsewhere
- [ ] Changing a product value (e.g., a label, range, or input limit) would require editing only one section
- [ ] No copy-pasted I/O definitions between Capabilities and Flows — flows reference, don't redefine

**Completeness:**
- [ ] Every capability lists, where applicable: input constraints with user-facing rationale, processing at product level, output with meaning
- [ ] Every flow lists: user goal, steps, expected outcome, corner cases with user-visible behavior
- [ ] All corner cases state what the user experiences, not HTTP status codes
- [ ] Glossary defines every product-specific term used in Capabilities and Flows

**Consistency with implementation:**
- [ ] Spec behavior matches current code in `src/` — if not, the gap is flagged as an open question, not silently resolved
- [ ] No spec feature describes behavior that isn't implemented (unless clearly marked as target/future with version)
- [ ] API tests in `tests/api/` cover the capabilities described in the spec (behavioral equivalence, not schema duplication)

If any checkbox fails, fix the spec structure before implementing code changes.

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

This repo is structured so that each spec-driven commit can be turned into a SWE-Bench task by
`aaiforge generate`. To keep generation working:

- **One commit per change:** commit the spec change and the code that satisfies it **together in a
  single commit**. `aaiforge generate` turns one commit into one task by diffing it against its
  parent — so the spec edit and its implementation must travel in the same commit, or neither half
  is captured correctly.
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
- These conventions are not machine-checked — follow them by hand before committing.
- **`verify:repo`** (the npm script) runs `bun test` to confirm all tiers pass before you commit.
