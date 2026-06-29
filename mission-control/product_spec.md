# aaiforge — Product Spec

The single source of truth for what aaiforge is and how it behaves. The spec leads: deliberate
changes land here *before* the code changes, and the code is kept in step with it.

## 1. Purpose

aaiforge lets an engineer build a real product spec-first and have each normal commit turn into a
fair, validation-ready SWE-Bench-Licensed benchmark task — with minimal extra effort. It is a
command-line tool for engineers who want their everyday product work to double as benchmark data.

## 2. Glossary

- **Product repo** — a convention-following app that aaiforge scaffolds and you build in, or an existing repo following the conventions via `extraction.json`.
- **Task** — the generated SWE-Bench-Licensed benchmark artifact (a directory).
- **Manifest** — `extraction.json` at the root of a product repo. Declares runtime, boot command, health-check path, spec file, test tiers, install command, and test runner that task generation reads.
- **Spec-driven commit** — a commit that updates the product spec in the same change as the code.
- **Test runner** — engine used to execute graded API tests: `bun` for TypeScript/Bun projects (default) or `pytest` for Python projects.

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

### 3.2 Generate a benchmark task from a commit (or commit range)
Turns a spec-driven commit — or a run of consecutive commits — into a complete SWE-Bench-Licensed
task.

**Input:** a product repo and a commit in it (defaulting to the current repo and its latest commit);
an optional **base** to diff from (defaulting to the commit's parent), which folds every change
between the base and the commit into one task so several consecutive commits can become a single
task; and an optional task name (defaulting to the repo name plus the commit's short SHA).

**Steps:**
1. Read the manifest at the commit, or fall back to the conventional defaults if it is absent,
   taking the spec file path, runtime, test runner, and graded (API) test tier from it.
2. Diff the commit against the base — the commit's parent by default, or an earlier ancestor when
   folding multiple consecutive commits — and classify every changed file by role: the product spec,
   implementation code, the API (graded) tests, or repo-local files (unit/UI tiers and config)
   that are ignored.
3. Derive the grading lists by running the API tests against the base state with the commit's
   test changes applied using the configured test runner (`bun test` for bun runtime, `pytest -v` for python runtime): tests that go from failing to passing become FAIL_TO_PASS; tests that are
   already passing become PASS_TO_PASS.
4. Map each role to its task artifact: the spec change to a **readable, section-anchored diff
   embedded in `instruction.md`** — carrying enough of the product-spec change for a competent
   engineer to implement it; the implementation change to the hidden `solution/gold.patch`; the API
   test change to the held-out verifier (`tests/test.patch` plus the injected test files); and the
   repo at the base commit to a solution-free environment snapshot left at the base state.
5. Write the full task directory: the artifacts above plus the Dockerfile (which builds the solver
   environment at the base commit using base image selected by runtime — oven/bun:1 for bun, python:3.11-slim for python — with no spec patch to apply), the grading scripts,
   `tests/config.json` (base commit, patches, grading lists, task identity), and `task.toml`.

**Output:** a task directory containing exactly:
```
<task>/
  environment/
    <repo>.git.tar.zst     the repo at the base state, solution-free
    Dockerfile             builds the solver environment at the base commit
  instruction.md           what the solver must accomplish, including the product-spec
                           change as a readable, section-anchored embedded diff
  solution/
    gold.patch             the hidden reference solution
    solve.sh               applies the gold patch
  tests/
    config.json            base commit, patches, and the FAIL_TO_PASS / PASS_TO_PASS lists
    test.patch             the held-out test change
    inject/…               the held-out test files, injected at grade time
    grade.ts or grade.py, test.sh      the verifier entrypoint
  task.toml                task metadata (resources, timeouts)
```
The generated `Dockerfile`, `solve.sh`, and `test.sh` carry a benchmark canary marker, so the task
is detectable if it ever leaks into a training corpus. The task name from the input is used for the
`task.toml` name, the `instance_id`, and the default output directory.

**Key properties:**
- **Deterministic** — the same inputs produce the same task; the spec change is embedded
  mechanically as a git diff, so no LLM is involved.
- **Leak-free** — the reference solution is not present in the environment the solver sees.
- **Graded by the black-box surface** — only the API tests act as the verifier; UI and unit tests
  stay repo-local and are never graded.
- **Runtime-aware** — manifest declares runtime (`bun` or `python`) and test runner (`bun` or `pytest`); Dockerfile base image, test command, and grader script adapt accordingly while keeping output structure identical.

Not every commit yields a usable task. The command distinguishes critical errors (nothing is
written) from warnings (the task is still produced), and prints a status report; the specific
conditions and the report are described with the generate flow in §4.2.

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

### 4.2 Generate a task from a commit (or range)
**`aaiforge generate [--name <name>] [--repo <path>] [--commit <ref>] [--base <ref>] [--out <dir>]`**
generates a task (§3.2). The common case is running it inside your product repo with no arguments.
- `--name <name>` (optional): the task name; defaults to `<repo-basename>-<short-sha>`. It sets the
  task's name in `task.toml`, its `instance_id`, and the default output directory.
- `--repo <path>` (optional): the product repo; defaults to the current directory.
- `--commit <ref>` (optional): the commit to turn into a task; defaults to the latest commit (`HEAD`).
- `--base <ref>` (optional): the state to diff *from* (exclusive — it is the solver's starting point,
  not part of what they implement); defaults to the parent of `--commit`. Must be a proper ancestor
  of `--commit`. To fold several consecutive commits into one task, set `--base` to the parent of the
  first commit and `--commit` to the last.
- `--out <dir>` (optional): where to write the task; defaults to `<repo>/out/<name>`.

On a completed run it prints a **status report**: where the task was written, whether the spec and
code changed, how many API tests changed, the FAIL_TO_PASS / PASS_TO_PASS counts, and any warnings.
You then validate or submit the task with the official benchmarking tools.

**Critical errors** (abort, write no task, exit non-zero):
- the repo path does not exist;
- the path is not a git repository, or the commit cannot be resolved;
- there is nothing to diff against — `--base` was omitted and the commit has no parent, or the given
  `--base` cannot be resolved, is not a proper ancestor of the commit, or equals the commit;
- `extraction.json` is present but is not valid JSON.

**Warnings** (the task is still produced and the command exits 0; each one is reported):
- no `extraction.json` was found, so the conventional defaults were assumed;
- the manifest is missing fields, or declares a path that does not exist;
- the commit does not change the product spec (so `instruction.md` has no spec diff to show and may
  be misleading);
- the commit has no implementation change (the gold patch is empty);
- the commit changes no API tests (no held-out verifier was added);
- no API test goes from failing to passing (the task has no reward signal and is not gradeable
  as-is).

## 5. Exit codes

- `0`: success; the task was generated (warnings, if any, are reported).
- `1`: critical error (generation could not run, or the create target already exists).
- `2`: usage error (bad or missing arguments).

## 6. Out of scope

Task *quality* validation (whether a task passes an oracle run, and how hard it is for models) is
done with the official benchmarking tools, not aaiforge. Checking that a repo follows the
extraction conventions, app kinds beyond `web-app`, and other future directions live in
[`roadmap.md`](./roadmap.md).
