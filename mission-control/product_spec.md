# aaiforge — Product Spec

The single source of truth for what aaiforge is and how it behaves. This spec describes the
**current implementation**; deliberate changes land here *before* the code changes.

## 1. Purpose

aaiforge lets an engineer build a real product spec-first and have each normal commit turn into a
fair, validation-ready SWE-Bench-Licensed benchmark task — with minimal extra effort. It is a
command-line tool for engineers who want their everyday product work to double as benchmark data.

## 2. Glossary

- **Product repo** — a convention-following app that aaiforge scaffolds and you build in.
- **Task** — the generated SWE-Bench-Licensed benchmark artifact (a directory).
- **Manifest** — `extraction.json` at the root of a product repo. Declares the boot command, the
  health-check path, the spec file, the test tiers, and the install command that the extractor reads.
- **Spec-driven commit** — a commit that updates the product spec in the same change as the code.

## 3. Capabilities

What aaiforge can do, described as a contract: concrete **input**, the **steps** it performs, and
the concrete **output artifacts** you can build on. The exact commands that invoke these live in §4.

### 3.1 Scaffold a product repo
Produces a new, runnable product repo that already follows aaiforge's conventions, ready to build
in spec-first. Every file is useful — there is no demo feature to delete.

**Input:** the app kind (currently `web-app`), a project name, and an optional destination.

**Steps:**
1. Copy the `web-app` template into `<dest>/<name>` (excluding `node_modules` and `.git`).
2. Set the package name to `<name>`.
3. Initialize a git repository in the new directory.

**Output:** a git-initialized repo at `<dest>/<name>` containing exactly:
```
<name>/
  package.json, tsconfig.json, bun.lock, .gitignore   project + toolchain config
  extraction.json                                      the manifest (see Glossary)
  CLAUDE.md                                            authoring guide for building in this repo
  mission-control/
    product_spec.md                                    the product spec (Capabilities + User Flows)
    roadmap.md                                         ordered next slices
    testing-guidelines.md                              how to write and review tests
  src/
    server.ts                                          backend, including a health check
    ui/  (App.tsx, index.html, main.tsx)               minimal frontend
  tests/
    api/  (boot.ts, health.api.test.ts)                black-box API tier — extraction-eligible (graded)
    ui/   (app.ui.test.ts)                             UI tier — repo-local (never graded)
    unit/ (.gitkeep placeholder)                       unit tier — repo-local (never graded)
```

### 3.2 Extract a benchmark task from a commit
Turns a single spec-driven commit into a complete SWE-Bench-Licensed task.

**Input:** a product repo, and a commit in it. The repo must have a valid manifest.

**Steps:**
1. Read the manifest as of that commit.
2. Diff the commit against its parent and classify each changed file (spec / implementation / tests).
3. Determine which API tests go from failing to passing at the parent state, and which stay passing.
4. Write the task directory.

**Output:** a task directory containing exactly:
```
<task>/
  environment/
    <repo>.git.tar.zst     the repo at the commit's parent state, solution-free
    Dockerfile             builds the solver environment and applies the spec change at setup
    spec.patch             the spec change applied during setup
  instruction.md           what the solver must accomplish
  solution/
    gold.patch             the hidden reference solution
    solve.sh               applies the gold patch
  tests/
    config.json            base commit, patches, and the FAIL_TO_PASS / PASS_TO_PASS lists
    test.patch             the held-out test change
    inject/…               the held-out test files, injected at grade time
    grade.ts, test.sh      the verifier entrypoint
  task.toml                task metadata (resources, timeouts)
```
The generated `Dockerfile`, `solve.sh`, and `test.sh` carry a benchmark canary marker, so the task
is detectable if it ever leaks into a training corpus.

**Key properties:**
- **Deterministic** — the same inputs produce the same task; no LLM is involved.
- **Leak-free** — the reference solution is not present in the environment the solver sees.
- **Graded by the black-box surface** — only the API tests act as the verifier; UI and unit tests
  stay repo-local and are never graded.

It fails, with a clear message, if the repo has no valid manifest or the commit produces no test
that goes from failing to passing.

### 3.3 Check a repo follows extraction conventions
Reports whether a product repo is shaped so its commits can be extracted into tasks.

**Input:** a product repo.

**Steps:**
1. Load and validate the manifest.
2. Run each convention check.
3. Report a pass, or the list of specific violations.

**Output:** a pass result, or a list of violations. Checks performed:
- the manifest is valid (required fields present, declared paths exist);
- the graded (API) tests do not import implementation internals;
- implementation code avoids nondeterministic calls (clock, randomness, etc.);
- a feature/fix commit also changes an API test.

## 4. User flows (the CLI)

How you invoke each capability. The command, its arguments, and its options are the user-facing
contract.

### 4.1 Start a new project
**`aaiforge create web-app <name> [dest]`** — scaffold a new product repo (§3.1).
- `<name>` (required): the project name; letters, digits, `-`, and `_` only.
- `[dest]` (optional): where to create it; defaults to the current directory. The repo appears at
  `<dest>/<name>`.
- **You then:** `cd` in, install dependencies, confirm the repo is green, and start building
  features spec-first.
- **Corner cases:** if the target already exists it fails rather than overwrite; missing or invalid
  arguments print usage.

### 4.2 Extract a task from a commit
**`aaiforge extract <repo> <commit>`** — extract a task (§3.2) from `<commit>` in `<repo>`.
- `<repo>` (required): path to the product repo.
- `<commit>` (required): the commit to turn into a task.
- **You then:** see where the task was written and how many tests go failing→passing versus
  stay-passing.
- **Corner cases:** a non-existent repo path, an invalid manifest, or a commit with no
  failing→passing test fails with a message.

### 4.3 Check a repo is extractable
**`aaiforge verify [repo]`** — run the convention checks (§3.3).
- `[repo]` (optional): the repo to check; defaults to the current directory.
- **Corner cases:** a missing or invalid manifest, or any convention violation, is reported and the
  command fails.

## 5. Exit codes

- `0` — success.
- `1` — runtime error (extraction failed, a check found violations, or the create target exists).
- `2` — usage error (bad or missing arguments).

## 6. Out of scope

Task *quality* validation — whether a task passes an oracle run, and how hard it is for models — is
done with the official benchmarking tools, not aaiforge. App kinds beyond `web-app` and other
future directions live in [`roadmap.md`](./roadmap.md).
