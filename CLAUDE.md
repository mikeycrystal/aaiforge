# CLAUDE.md — working in aaiforge

aaiforge is a spec-driven tool repo. `mission-control/product_spec.md` is the source of truth; change it
before/with implementation. `mission-control/roadmap.md` lists the next slices in order.

## Layout
- `templates/web-app/` — the convention skeleton `create` scaffolds. **Editing the conventions for product
  repos = editing this template.** Keep it always-green (`cd templates/web-app && bun run verify:repo`).
- `extractor/extract.mjs` — the deterministic repo→task pipeline (two-tier: HTTP + UI). No LLM, ever.
- `cli/` — thin `create` / `extract` entrypoints.
- `out/` — gitignored scratch for generated tasks.

## Rules
- The extractor must stay **LLM-free**. A model only attempts/calibrates generated tasks downstream.
- Template and extractor share ONE set of conventions — change them together so scaffold stays extractable.
- `ai-provenance-app` is a living instance ≈ `templates/web-app` + product features; when its *skeleton/conventions*
  change, fold them back into `templates/web-app`.
