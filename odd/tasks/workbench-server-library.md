# T3b: workbench-server library methods (ADR-0013 decisions 9, 16, 18, 19)

Expose through `packages/workbench-server` **only** what the Library view needs. Build it on `packages/library` and `packages/harness` with no duplicated logic. Call the existing functions, among them:

- `catalogAcrossLibraries` and `searchAcrossLibraries` from `harness/src/libraries-tool.ts`;
- `listLibrariesTool`, `createLibraryTool`, `registerLibraryTool` and `renameLibraryTool`;
- `importFolder` from `harness/src/folder-import-tool.ts`, which has `onStart`, `onFile` and `signal` since T3a;
- `resolveLibraryPath` and `LibraryCatalog`.

The project directory is the harness `workspace`, so the harness confinement applies unchanged.

## Server options (additive to `createWorkbenchServer`)

- `registry`: path of the library registry. The Electron main passes `<userData>/libraries.json`, and tests pass a temporary path.
- `defaultLibraryRoot`: default `<project>/library`. It is used as a single unnamed library when the project has no `libraries.json`.
- `now`: an injected clock, so timestamps are deterministic in tests.
- No network grant exists in this build. `lookupOnline: true` is refused with code `network_not_granted`, and no HTTP client is ever created.

## Methods (add each to the typed `Methods` map, with runtime param validation)

- `library.libraries` → `{ path: LibraryLocation[]; registered: LibraryLocation[]; defaultUnnamed: boolean }`.
- `library.sources` `{ libraryId?: string; filter?: string; offset?: number; limit?: number }` → `{ total; rows }`.
  - `libraryId` omitted means all libraries in the path.
  - Each row is `{ qualifiedRef; libraryId; libraryName; sourceId; title; firstAuthor?; year?; venue?; pdf: "attached" | "none"; searchable: "full_text" | "abstract_only" | "not_indexed"; importedFrom? }`.
  - Path order holds, then the catalogue order.
- `library.source` `{ qualifiedRef }` → the detail:
  - metadata: title, authors, venue, year, identifiers, abstract and keywords;
  - `fullText`: `{ byteHash; bytes; retrievedFrom?; importId?; importedAt? }` or `null`;
  - `searchable`;
  - `provenance`, as `LibraryCatalog.provenance` gives it.
- `library.sameWork` → the groups of the cross-library catalogue with more than one library.
  - Each group has its records side by side, plus `differs: string[]` naming the fields whose values differ.
  - It is read-only, and no merge exists.
- `library.path.save` `{ resolution: string[]; policies?: Record<string, LibraryPolicy> }`.
  - It writes the project's `libraries.json` atomically (temp file, then rename), then re-reads it through `resolveLibraryPath`, which validates it.
  - If a small writer is truly needed, add an exported `writeLibraryPath` to `packages/library/src/libraries.ts` with its own test, and do not inline file logic in the server.
- `library.create` `{ id; name; root }`, `library.register` `{ root }` and `library.unregister` `{ id }`, which deletes no file.
- `library.rename` `{ id; name }`.
  - The person confirms in the UI. The method requires `confirmed: true`, and refuses with code `confirmation_required` otherwise.
- `library.retrieve` `{ query; match?: "any" | "all"; limit? }` → `searchAcrossLibraries`, unchanged.
- `import.folder.preview` `{ folder; libraryId }` → `{ pdfs; nonPdf; alreadyKnown }`, with no write. `alreadyKnown` is counted by content hash; reuse library helpers.
- `import.folder.start` `{ folder; libraryId; lookupOnline: boolean }` → `{ taskId }`.
  - It refuses a read-only library (`read_only_library`).
  - It runs in the background inside the server.
- `import.folder.cancel` `{ taskId }`.
- `tasks.list` → every task: `{ id; kind: "folder_import"; owner: "app"; state: "queued" | "running" | "done" | "failed" | "cancelled"; progress?; result? }`. The tasks are held by the server, so they survive a window reload.
- **Events**, delivered over both transports:
  - `task.updated` `{ task }`, sent after each file and on every state change;
  - `library.changed` `{ libraryId }`, sent after any write.

## Fixture

Write `src/fixture.ts`, which exports `createFixtureProject(dir, { now })`. It builds a deterministic project with library APIs only:

- Two named libraries, `thesis` (about 12 sources, some with an attached small PDF and full text, some abstract-only) and `lab-shared` (read-only in the path, about 6 sources, 2 sharing a DOI with `thesis` but with a differing field).
- A registry and a `libraries.json`.
- A folder `papers/` with about 6 small PDFs that covers the outcomes. Use the techniques of `packages/library/src/folder-import.test.ts` for the fixture PDFs and text extraction.

The fixture is used by the server tests now and by the tests/ui view tests later. It must not need the network or GROBID. When GROBID is absent, the harness extraction must degrade, not fail: check how `importFolder` behaves with no `post`, and if it would reach a network host, inject a local extractor through the existing context.

## Tests (node:test, RED then GREEN)

- One test per method: a happy path, invalid params, and the refusals (`confirmation_required`, `read_only_library`, `network_not_granted`).
- Folder import: progress events in order, cancel mid-run, resume giving `skipped_known` with no duplicates, and the task surviving in `tasks.list`.
- **Contract test** (`src/contract.test.ts`): every method's real response and every emitted event pass the protocol validators. Unknown fields in requests are rejected.
- Over the HTTP transport, one round trip of `library.sources` against the fixture.

## Allowed edit surfaces

packages/workbench-server/**
packages/library/src/libraries.ts
packages/library/src/libraries.test.ts
odd/tasks/workbench-server-library.md

## Checks

- `node_modules/.bin/tsc --build`.
- `node --test` for `workbench-server`, and for `library` if it was touched (471 or more passing).
- `node_modules/.bin/biome check .`, which must stay at 0 errors, 4 warnings and 2 infos.

## Rules

- No network, models or credentials.
- Do not commit.
- Fill `## Observed`.

## Observed

**Built (2026-10-25, not committed).**
- `packages/library/src/libraries.ts`: exported `writeLibraryPath`. It writes a candidate `libraries.json` into a scratch directory inside the project, validates it with `resolveLibraryPath`, renames it into place, and removes the scratch directory. A refused path leaves the old file and no temporary file.
- `packages/workbench-server`:
  - `schema.ts` (a small strict schema language), `methods.ts` (every method and event declared once; the `Methods` type is inferred from it), `protocol.ts` (re-exports the types and adds `validateParams`, `validateResult` and `validateEvent`).
  - `library-service.ts` (library methods), `import-tasks.ts` (preview, start, cancel, list) and `errors.ts`.
  - `fixture.ts` (`createFixtureProject`, also exported from `index.ts`), `test-support.ts`, and `server.ts` (the options `registry`, `defaultLibraryRoot` and `now`, params validated by schema for every method).
  - `utility-entry.ts` accepts `--registry` and `--default-library-root`, and `http-entry.ts` accepts `--registry`. The main process of `workbench-app` was not touched and does not pass them yet.
- The package now depends on `@gentle-science/harness` and `@gentle-science/library` (`workspace:*`), with tsconfig references. `pnpm-lock.yaml` changed only in the importer entry.
- Error codes beyond the spec: `not_found`, `rejected` (a library or harness refusal with its fixed message), `invalid_params`. Messages from system errors, parse errors and long texts are never echoed (`internal`).
- Fixture, all from library APIs: `thesis` (12 sources; 1–4 hold a real small PDF with extracted text; 5–8 abstract only; 9–12 bare), `lab-shared` (6 sources, read-only in the path; S-0001 and S-0002 share a DOI with thesis and differ in year and venue), and `papers/` with 6 PDFs and 1 text file (`broken.pdf`, `known.pdf` byte-identical to thesis S-0001, `new-a`, `new-b` with an unresolvable DOI, and two `notes.pdf` in different folders).
- No network: the import passes `post` returning 503, so GROBID is "unavailable" and extraction falls back to the local PDF reader. It also passes an `http` that always refuses, and `requestBudget: 0`. `lookupOnline: true` is refused with `network_not_granted` before anything runs. No HTTP client is created.

**RED.**
- Library: `libraries.test.ts` first failed to compile with `TS2305: Module './index.js' has no exported member 'writeLibraryPath'`.
- Server: the new tests first failed to compile with `TS2353: 'registry' does not exist in type 'WorkbenchServerOptions'`. After `server.ts` and the services existed, the first run had 9 of 42 failing. Causes: the fixture admitted only sources with a DOI (8 and 2 instead of 12 and 6; fixed by `policy: { admitWithoutIdentifier: true }`), `importedAt` read from the wrong record (now `retrievedAt` of the PDF asset), and a malformed `qualifiedRef` that answered `rejected` instead of `invalid_params`.

**GREEN (worktree root).**
- `node_modules/.bin/tsc --build` → exit 0.
- `node --test` in `workbench-server` → 42 pass, 0 fail, run three times (the 19 old tests plus 23 new: 11 in library-methods, 7 in import-folder, 3 in contract, 3 in library-transport).
- `node --test packages/library/dist/*.test.js` → 476 pass, 0 fail.
- `node_modules/.bin/biome check .` → 0 errors, 4 warnings, 2 infos.
- The UI tests (`tests/ui`) and Electron were not rerun.

**Left open.**
- Cancel is checked between files only (the library's rule), so a cancelled task can show `running` for the length of one file.
- Every read re-opens the catalogue and runs the harness confinement check (a tree walk), so `library.sources` is not cached; large libraries will need a cache and `library.changed` invalidation.
- `library.path.save` emits no `library.changed`, since it has no `libraryId`.
- The folder walk in `import.folder.preview` is a small local copy of the harness's private `folderFiles` (symlinks refused, confined to the project). Exporting that function from the harness would remove the duplication, but the harness is outside this task's edit surfaces.
- `workbench-app` main does not pass `registry` (`<userData>/libraries.json`) yet.
- Folder import with the local reader alone identifies nothing by DOI offline, so the fixture covers `failed`, `skipped_known`, `unidentified` and `ambiguous`, but not `identified` or `identified_from_header` (those need GROBID or Crossref).
