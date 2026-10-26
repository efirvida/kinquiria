# T8a: workbench-server methods for the Manuscript view (ADR-0013 decisions 4, 5, 7 and 20; #184)

Work in `/home/efirvida/Desktop/dev/gs-wt/manuscript` (branch `feat/workbench-manuscript`). Add **only** server methods, in the style of the existing ones (`methods.ts`, `library-service.ts`, `files.ts`, `errors.ts`, `test-support.ts` and `contract.test.ts` in `packages/workbench-server/src`). Reuse:

- `listProposals`, `decideProposal` and `proposeChange` from `packages/harness/src/proposals.ts`. Agent writes are revision-bound proposals: a person accepts, and a stale proposal applies nothing.
- The harness `workspacePath` confinement.

The mockups to serve are `docs/design/mockups/manuscript.html` and `manuscript-comment.html`. Read them for the data the view needs.

## Methods (declared once in `methods.ts`, validated both ways)

- **`manuscript.list`** → the `.tex` files in the project: `{ path; title?; bytes; revision }[]`.
  - `title` comes from `\title{…}` when it is found.
  - `revision` is `sha256:…`, the same form proposals use.
- **`manuscript.read` `{ path }`** → `{ text; revision; outline: { level; title; line }[] }`.
  - The outline lists `\part`, `\chapter`, `\section`, `\subsection` and `\subsubsection`, read with a small parser in this package. It skips commented lines.
- **`manuscript.save` `{ path; text; baseRevision }`** → `{ revision }`, or the error `conflict` with the current revision when the file changed since `baseRevision`.
  - The write is atomic: a temporary file, then a rename. It is a person's edit, so it needs no confirmation.
- **`manuscript.proposals` `{ path? }`** → the proposals targeting `.tex` files, or that one file, each with its status and an `inputsChanged` flag.
  - The proposals root is configurable through a server option. It defaults to the root the harness uses; find it with grep.
- **`manuscript.decide` `{ proposalId; decision: "accept" | "reject"; reason?; confirmed: true }`**.
  - The UI holds the person's confirmation, so the server passes `decideProposal` a `ConfirmUi` that answers yes only when `confirmed` is true. Otherwise it refuses with `confirmation_required`.
  - The method returns the resulting status. A stale proposal shows as `stale` and changes no file.
- **`manuscript.build` `{ path }`** → `{ status: "toolchain_unavailable"; reason }`. This build ships no TeX toolchain, and it must say so plainly (decision 20). Do not shell out to `latexmk`, `tectonic` or `pdflatex`.
- **Event `manuscript.changed` `{ path; revision }`**, sent after a save or an accepted proposal, and for outside edits that the existing `files.changed` watcher sees on `.tex` files.

## Fixture

Extend `createFixtureProject` with `manuscript/main.tex`: a title, three sections and a short paragraph with a `\cite{…}`. Add two proposals against it, written with `proposeChange` as the agent would:

- one that is still fresh;
- one made stale by a later edit to the file.

## Tests (node:test, RED then GREEN)

- Each method, including the outline.
- Save: the conflict path, an atomic write, and confinement.
- Decide:
  - accept a fresh proposal, and the file changes and the event fires;
  - accept the stale one, and it becomes `stale` and the file is unchanged;
  - reject a proposal;
  - decide without `confirmed`, and it is refused.
- Build reports `toolchain_unavailable`, and no child process is spawned (stub `child_process`).
- Extend `contract.test.ts`.

## Allowed edit surfaces

packages/workbench-server/src/manuscript.ts
packages/workbench-server/src/manuscript.test.ts
packages/workbench-server/src/latex-outline.ts
packages/workbench-server/src/latex-outline.test.ts
packages/workbench-server/src/fixture.ts
packages/workbench-server/src/methods.ts
packages/workbench-server/src/server.ts
packages/workbench-server/src/contract.test.ts
packages/workbench-server/src/index.ts
odd/tasks/workbench-server-manuscript.md

## Checks

From `/home/efirvida/Desktop/dev/gs-wt/manuscript`:

- `node_modules/.bin/tsc --build`;
- `node --test dist/*.test.js` in `packages/workbench-server`, with 96 or more passing. The fixture change must not break the library tests: adjust counts only where a test lists every file;
- `node_modules/.bin/biome check .`, which must stay at 0 errors, 4 warnings and 2 infos.

## Rules

- No network, models, credentials or TeX.
- Never run `git stash`.
- Keep tool output short.
- Do not commit.
- Fill `## Observed`.

## Observed

- RED: `tsc --build` failed with TS2307 (`./latex-outline.js` missing) and, after the schemas were declared, TS2740 (`server.ts` table lacked the six `manuscript.*` handlers). The contract test failed until it exercised the new methods and event.
- GREEN: `tsc --build` clean. `node --test dist/*.test.js` in `packages/workbench-server`: 119 tests, 119 pass (96 before; +6 outline, +17 manuscript). `biome check .`: 0 errors, 4 warnings, 2 infos.
- Mutations caught: no baseRevision check (2 fail), in-place write instead of rename (1), no `confirmed` gate (1), no `.tex` gate (3).
- Methods: `manuscript.list|read|save|proposals|decide|build`; event `manuscript.changed`. `confirmed` is an optional bool in the schema, so omitting it gives `confirmation_required`, not `invalid_params`.
- Proposals root: server option `proposalsRoot`, default `proposals` (the harness default in `delegation/code.ts`). Fixture proposals live in `project/proposals`.
- `conflict` carries the current revision as structured data, never in the message. `MethodError` takes an optional `data: { revision }` (`errors.ts`); `WorkbenchError` has optional `data?: { revision: string }` (`protocol.ts`); `server.ts` `fail` passes it through; `isResponse` rejects a malformed `data`. Absent for every other error, so existing clients are unaffected. Tests in `manuscript.test.ts` (conflict `data`, no `sha256` in the message, `isResponse` shapes, no `data` on other errors). Re-run: 121 of 121 pass, biome 0 errors, 4 warnings, 2 infos.
- Watcher events: `files.changed` also feeds `manuscript.changed` for `.tex` paths; a revision already announced by a save or accept is not repeated.
- Atomic write proven by a hard link: the old name keeps the old bytes after a save. Build test stubs all `child_process` spawners (count 0) and checks the source has no TeX tool names.
- `index.ts` unchanged: nothing new needs exporting.
- Not done: no commit; nothing run against a real TeX toolchain, by design.
