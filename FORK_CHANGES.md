# Fork Changes — FrameAutomata/career-ops

Customizations in this fork that diverge from upstream career-ops-hq/career-ops (formerly santifer/career-ops).

This file is the only divergence. Text mode (#3343) and the multi-CLI batch runner
(#738) are merged upstream, so the fork carries upstream's versions of both.

## Branch layout — `main` and `dev/batch-local-llm` are the same commit

`setup.ps1` / `setup.sh` in `job-search-pipeline` clone this fork with
`--branch dev/batch-local-llm`, so that branch is what every install runs.
`main` is the default branch, so it is what a plain `git clone` of this fork
gets. **Both must carry everything**: a branch that predates `--cli` is a trap — the
pipeline's `run.sh`/`run.ps1` always pass `--cli "$BATCH_CLI"`, and an arg parser
without it exits 1 on an unknown option, so `--batch` dies immediately.

Keep the two refs at the same commit. Do not let `main` drift behind again, and
do not repoint setup at `main` while existing checkouts track
`dev/batch-local-llm` — they would silently stop receiving updates.

## Fork-local files

`config/local-paths.txt` (gitignored) declares `FORK_CHANGES.md` to upstream's
`validate-system-paths-coverage.mjs`, which requires every tracked file to sit in
`SYSTEM_PATHS` or `USER_PATHS`. See DATA_CONTRACT.md → "Fork-local paths"
(upstream #2421). Declaring it there rather than in `update-system.mjs` is the
point: `apply` overwrites that file and git re-merges it on every sync, so a
declaration inside it would be erased by the process it exists to constrain.
