# Roadmap: ordered next slices

1. Python runtime support — DONE via manifest `runtime` and `test_runner` fields, pytest parser, python Dockerfile template, and grade.py template. Enables Python library repos like Parity to generate tasks spec-first without forking aaiforge.

2. Adopt the codimango task format/harness: emit a canonical `task.toml` and the standard
   `test.sh` + `run_script.sh` + `parser.py` grading harness (replacing the homegrown `grade.ts`),
   so generated tasks match codimango's own tooling. Keep generation self-contained and offline:
   vendor/sync the format, do not call `codimango task init` at runtime (it is networked and
   non-deterministic). Reconcile the `FAIL_TO_PASS`/`PASS_TO_PASS` key casing while doing so.

2. Re-introduce extraction-convention checking. Context: the generate refactor removed the old
   `aaiforge verify` command in favor of a best-effort manifest + warnings at generation time. That
   trades up-front linting for "generate anyway, then tell you what's wrong." A future check (a
   `--check`/lint mode, or a pre-commit hook) could catch the structural violations `verify` used to
   flag — API tests importing from `src/`, nondeterministic calls in `src/`, feat commits that touch
   `src/` without a matching API test — before a commit is even made. The product spec's Out-of-scope
   section already points here, so this belongs on the roadmap until built.

3. `--strict` (warnings-as-errors) for `generate`. Context: the two-bucket outcome model
   (critical → exit 1, warning → exit 0 + report) lets a thin/incomplete task still be produced. A
   `--strict` flag would promote warnings to failures so CI can gate on "no warnings", without
   changing the default best-effort behavior.

4. Emit a task README. Context: the generated task directory has no README today, but benchmark
   submission expects one (description, completion rates, canary note, anti-cheat analysis). Generate
   a starter README from the commit + grading lists so the author fills in less by hand.

5. More app kinds beyond `web-app`. Context: `create` only scaffolds the `web-app` template. Other
   kinds (CLI tool, API-only service) would broaden the range of repos that can produce tasks. The
   product spec's Out-of-scope section points here.
