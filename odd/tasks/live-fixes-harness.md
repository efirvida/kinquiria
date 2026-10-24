# Fixes found by the first live run against the real providers (harness side)
Objective: two defects that only a real run showed.
Branch: `feat/harness-live-fixes` (checked out in this worktree, installed offline). Package: `packages/harness`.
Evidence: a real search saved a run with 276 + 5 + 5 + 5 + 4 payload records; `importRun` admitted them in ONE library transaction whose journal file was 2.4 MB, after which every library tool failed with `ledger journal byte limit exceeded` (the guard in `assertLedgerTree`, `packages/harness/src/pdf.ts`, rejects a journal file over 2 MiB). Also the search summary cut the combined list at 100 rows, so the provider that answered first (276 rows) hid the one that answered last (PubMed, 4 rows).

## Specs
- **S1 Batch the import.** In `importRun` (`packages/harness/src/write-tools.ts`), admit at most 25 entries per `admitImport` transaction: split a payload's ingested entries into consecutive batches of 25, one `admitImport` call per batch with its own import id, in order. Report one outcome per payload as before (entries total, accepted only if every batch was accepted, problems concatenated, plus a `batches` count). A payload with zero entries is reported, not admitted, as today. Repeating the same import still adds no sources (keep that test passing).
- **S2 Fair summaries.** In `searchProviders` (`packages/harness/src/discovery-tools.ts`), cap the rows summarised PER PROVIDER at `min(limit, SEARCH_RESULT_LIMIT / number of providers asked, rounded up)`, keep the overall `SEARCH_RESULT_LIMIT` of 100, and report in `omitted` the rows left out, so no provider's rows can hide another's. Keep the order of providers as asked.
- **S3** A scale test: import a hand-built run of 300 entries from one provider and check that afterwards every read-only library tool (`queryLibrary` `keyword_groups`, `bibliometrics`) still works and the largest journal file is under 1 MiB.

## Tasks
- **T1** | S1-S3 | test-first | write the tests first (additions to `packages/harness/src/write-tools.test.ts` and `discovery-tools.test.ts`) and observe them FAIL.
- **T2** | S1-S3 | implement until green.
- **T3** | docs | append a Log to this file: RED line, GREEN counts, what is not done.

## Rules
Do NOT commit and do NOT push (the parent verifies and commits); no network; no new dependency. From this worktree root: `cd packages/harness && ../../node_modules/.bin/tsc --build && node --test --test-reporter=tap dist/*.test.js extensions/*.test.mjs | grep -E "^# (pass|fail)"` (harness is 182 passing) and `node_modules/.bin/biome check .` must report exactly 4 warnings and 2 infos, no errors.

## Log

- T1 RED (tests added before implementation): `# pass 182`, `# fail 4`.
- T2 GREEN: `packages/harness` reports `# pass 186`, `# fail 0`.
  S1 covers empty/exact/partial 25-entry boundaries and repeat imports; S2 covers
  per-provider limits, requested order, rounding, the overall cap and omissions;
  S3 imports 300 entries, exercises all five read-only library queries and checks
  that the largest journal is under 1 MiB.
- T3 validation: Biome reports 4 warnings and 2 infos, no errors. Existing
  diagnostics outside the allowed files were left unchanged.
- Nothing deferred from S1-S3. No network, new dependencies, commits or pushes.
  Initial test compilation issues and formatting errors were corrected before
  recording the final results. No base-copy differential run: only the specified
  build/test and Biome verification commands were authorized.
- **Parent review**: harness 186/186 and lint (4 warnings and 2 infos) repeated by the parent. Checked on the REAL saved run (295 records from five providers) that broke the ledger: now imported in 12 batches of at most 25 entries, largest journal file 380,965 bytes (it was 2.4 MB), and `keyword_groups`, `bibliometrics` and `author_proposals` all work on the 260-source library.
