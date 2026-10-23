# M4 minimal CLI (#56)
Objective: a person can check, hand off and build a record without writing code, which unblocks the human reuse test #58.
Branch: `feat/m4-minimal-cli` from `60e166d`. No push/PR/merge until authorized.

## Specs

- **S1 — Authorized.** Owner chose "#56 CLI mínima" over further M5 work (ADR-0003: M5 extensions come after the reuse gate), then approved this spec.
- **S2 — Package.** `packages/cli` (`@gentle-science/cli`), binary `research`, `node:util` `parseArgs`, no new dependencies. Exit codes: `0` ok, `1` the record has problems, `2` usage error or not a ledger.
- **S3 — `research check [ledger]`.** Default ledger is the cwd. Prints drift and conflicts; `--json` prints the `CheckResult`. Writes nothing: a directory without `ledger/journal` is refused before `FileLedger` is constructed (its constructor creates directories).
- **S4 — `research handoff [ledger] [--library dir] [-o file] [--json]`.** Markdown (or JSON) to stdout or the file; exit `1` when integrity is not ok, output still produced.
- **S5 — `research build <template> --out dir [--ledger dir] [--library dir] [--artifact-root dir]`.** Delegates to `buildManuscript`; lists problems, exit `1` when any.
- **S6 — Non-goals.** Pandoc, ledger writes, npm publishing (#19), Pi wiring.

## Tasks

- **T1** | S2–S5 | parent, test-first | done — RED: tsc `Cannot find module './cli.js'`, then a stub returning 2: 15/15 fail. GREEN 15/15; workspace `pnpm test` exit 0 (core 45, ledger 129, compute 13, library 209, harness 49, writing 36, cli 15), typecheck 0, lint baseline (4 warnings/2 infos, none in cli)
- **T2** | S1–S6 | parent | done — acceptance on real records (L1), README/CHANGELOG/package README, local commit

## Log

- **L1** — Acceptance, on copies in `/tmp`, never on the originals.
  - **Round D record** (`experiments/m4/private/record-D`, 69 files):
    - `check`: exit 0, "No drift or conflicts detected." All 69 file hashes and the directory list are identical before and after.
    - `handoff -o`: exit 0. The output is byte-identical to the exported `handoff.md`, and the manifest still holds (67/67 hashes) afterwards.
    - A path that is not a ledger: exit 2 with usage.
  - **M6 record** (`experiments/m6/work` + `manuscript.md`): `build --ledger work --library work` gives exit 0, 0 problems. `manuscript.md`, `build-manifest.json`, `refs.bib` and the figures are byte-identical to the committed `work/build/`.
  - **Usability finding:** my first attempt passed `--library work/library` (the handoff's default layout) and got exit 1 with 3 `source_unknown` problems. Fail-closed worked, but the option was ambiguous, so the usage text and the package README now say that `--library` is the directory holding `sources/<id>.json`. Watch for this in #58.
  - **Limits:**
    - Agent-authored tests and acceptance, no independent verifier: no named high-risk item, and the CLI is additive and never writes to a ledger.
    - Not run by a human (#58).
    - `handoff`/`build` rebuild the disposable index.
    - Invoked as `node packages/cli/dist/bin.js`; no global install path is documented.
