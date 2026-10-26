# T3a: progress and cancel for the folder import (#190, ADR-0013 decision 19)

The workbench shows a folder import's progress and lets a person cancel it. Today `importPdfFolder` (`packages/library/src/folder-import.ts`) and the harness `importFolder` (`packages/harness/src/folder-import-tool.ts`) run to the end with no signal. Add two **optional, additive** inputs. The existing callers and tests must not change behaviour.

- `onFile?: (event: { index: number; total: number; file: FolderImportFile; counts: Record<FolderImportStatus, number> }) => void`, called after each PDF's outcome is known.
  - `index` is 1-based, and `total` is the number of PDFs after filtering.
  - `counts` is a copy of the running counts.
- `onStart?: (event: { total: number; nonPdf: number }) => void`, called once before the first file.
  - `nonPdf` is the number of listed files that are not PDFs.
  - The report also gains `nonPdf: number`. That is additive, and it is how the UI tells the summary that nothing was dropped.
- `signal?: AbortSignal`, checked **between** files, never in the middle of one.
  - When it is aborted, stop before the next file and return the partial report with `cancelled: true`.
  - Files not reached are not in `files`; the UI shows them as not reached.
  - A completed run has `cancelled: false`.
- **Resume** needs no new code: running again turns the imported files into `skipped_known`. Add a test that proves cancel followed by a re-run gives the full set, with no duplicate source.
- **Harness:** `ImportFolderRequest`, or its context, passes `onStart`, `onFile` and `signal` through to `importPdfFolder` unchanged.
- **Tests first** (RED, then GREEN):
  - in `packages/library/src/folder-import.test.ts`: progress order, totals and counts, abort after the first file, resume with no duplicates, and `nonPdf`;
  - in `packages/harness/src/folder-import-tool.test.ts`: the pass-through.

  Use the fixture style those files already use.

## Allowed edit surfaces

packages/library/src/folder-import.ts
packages/library/src/folder-import.test.ts
packages/harness/src/folder-import-tool.ts
packages/harness/src/folder-import-tool.test.ts
odd/tasks/folder-import-progress.md

## Checks

From `/home/efirvida/Desktop/dev/gs-wt/workbench`:

- `node_modules/.bin/tsc --build`. Another worker is adding packages in the same worktree at the same time. If its unfinished packages break the root build, build yours with `node_modules/.bin/tsc --build packages/library packages/harness` and say so.
- `cd packages/library && node --test dist/*.test.js`, which was 471 passing before.
- `cd packages/harness && node --test dist/*.test.js extensions/*.test.mjs`, which was 227 passing before.
- `node_modules/.bin/biome check packages/library packages/harness`, with no new errors or warnings.

## Rules

- No network, no model calls, no credentials.
- Do not commit.
- Fill `## Observed` with the RED and GREEN evidence and the test counts.

## Observed

- Implemented in `folder-import.ts`: `onStart`, `onFile`, `signal` on `importPdfFolder`; the report gains `nonPdf` and `cancelled`. The signal is checked at the top of each file's iteration, so a file in flight always finishes. Aborting during the last file gives `cancelled: false`. An already-aborted signal imports nothing and gives `cancelled: true`. `onStart` still fires in that case.
- Harness: the three inputs are on `ImportFolderContext` (not the request) and are passed through unchanged. They are spread only when defined.
- RED: 5 new tests added first (4 library, 1 harness). `tsc --build packages/library packages/harness` failed with TS2353/TS2339 (`onStart`, `signal`, `nonPdf` and `cancelled` unknown). The library test file also ran at runtime, 7 tests: 3 pass, 4 fail (new ones).
- GREEN: `node_modules/.bin/tsc --build` (root) is clean.
  - Library: `node --test dist/*.test.js` is 475/475 (471 before, +4).
  - Harness: `dist/folder-import-tool.test.js` is 4/4 (+1).
  - Harness full run (`dist/*.test.js extensions/*.test.mjs`) is 316/317. The one failure is `extensions/library.test.mjs` "library tools are read-only, sequential, explicit and start inactive". It expects the old tool list and now sees `library_list_libraries`, `library_search_across`, `library_create`, `library_register`, `library_rename` and `library_import_folder`. That comes from the earlier #191 commit, not from this change, and I did not touch that file. The "227 before" baseline in the spec is stale: the run now finds 317 tests.
- Biome: `biome check packages/library packages/harness` reports 1 warning and 2 infos, all in files I did not touch (`library/src/versions.ts` unused import, `admission.test.ts` useTemplate, `bibtex.test.ts` noUselessStringRaw). No findings in my files.
