# Import a folder of PDFs into the library (#190, backend only)
Objective: recursively identify local PDFs, admit them through the existing bibliographic pipeline, attach their bytes and text, and report every PDF without silent merges.

## Specs
- **S1** Recursively enumerate `.pdf` files case-insensitively, in deterministic relative-path order. Inject enumeration, reads, metadata extraction and DOI lookup. Hash with the existing asset helper; known hashes and duplicate content are skipped without creating sources or versions.
- **S2** Prefer a normalized header/first-pages DOI resolved to CSL fields. Offline/missing resolution degrades to header metadata or filename. Report exactly `identified`, `identified_from_header`, `ambiguous`, `unidentified`, `failed`, `skipped_known`, with counts, relative paths, optional source ids and reasons.
- **S3** Use `ingestCslJson` then `admitImport` with freshly loaded library state. Header/filename admission explicitly enables the existing `admitWithoutIdentifier` policy; candidate titles and conflicting identities remain pending/ambiguous. Unidentified input uses the filename stem as title and retains an `unidentified PDF: <relative path>` note in the CSL import's raw entry, not an invented canonical note field.
- **S4** Store the PDF through `storeAsset`, attach through `attachFullText`, use version kind `other`: possession of a PDF does not establish publication or preprint status. Extracted text feeds the existing derived-on-read retrieval index; no second index or admission path.
- **S5** Expose `library_import_folder` as an attributed additive WRITE tool, with the same no-confirmation policy as `library_import_run`. Reject workspace escapes and symlinks before admission. A shared Crossref request budget (0–300) supports offline use; local GROBID runs without consolidation, with Poppler fallback. No analogous CLI import command exists, so do not add a CLI command.

## Not done
UI, mockups, progress/cancel/resume controls, OCR, multi-provider identification, real-library evaluation. The report does not assert metadata correctness or scientific relevance. Admission and attachment are separate existing transactions, not one folder-wide atomic transaction; an attachment failure reports the admitted source id.

## Observed
- Built S1–S5 in the library module, harness wrapper, extension registration and capability manifest; ADR-0010 records the backend-only implementation.
- RED: `node_modules/.bin/tsc --build` failed first with missing `importPdfFolder` export (TS2305), and later with missing `./folder-import-tool.js` (TS2307), before their respective implementations.
- GREEN: library focused tests 3/3; harness focused tests 3/3. Covers text DOI normalization, header/filename fallback, unreadable-file continuation, deterministic ordering, duplicate bytes, no-op replay, thrown/undefined offline lookup, pending admission, workspace/symlink rejection, mocked GROBID/Crossref wiring, zero-budget Poppler fallback and retrieval of imported text.
- Full suites: library 466/466; harness 222/222. TypeScript build passed. Discovery source was not changed.
- No real GROBID or network requests observed: GROBID POST and Crossref HTTP are fixture-injected. A tiny generated PDF was processed by installed Poppler and retrieved through the public harness interface. Library unit tests use synthetic PDF markers with injected extraction. All test workspaces use system temp directories and are removed in teardown.
- The owner's `_tmp_/papers` was not read or imported. No UI was built and no real identification fraction was measured.
- Final `node_modules/.bin/biome check .` exits 1: 1 formatting error in untouched `packages/library/src/retrieve.test.ts:158`, 4 warnings, 2 infos. New code has no reported diagnostics after formatting/import-order corrections. `git show HEAD:packages/library/src/retrieve.test.ts` confirms the offending line already exists in HEAD; its working-tree diff is empty. The out-of-scope file is preserved, so the requested root check is not passing.

## Log
- Read GitHub issue #190 before implementation; explicit backend-only task scope supersedes the issue's earlier UI-first delivery note for this work unit.
- Reused `Counters`/`idsOnDisk` for import ids, existing admission policy for unidentified files, and `registerPdfExtractor`/TEI reader/`lookupCrossrefWork` for harness wiring. No dependencies, CLI behavior, canonical schemas or existing admission algorithms changed.
