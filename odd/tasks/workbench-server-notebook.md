# T10a: workbench-server methods for the Notebook view (ADR-0013 decisions 10, 12, 13 and 20; ADR-0015 decision 3)

Work in `/home/efirvida/Desktop/dev/gs-wt/notebook` (branch `feat/workbench-notebook`). Add **only** server methods, in the style of the existing ones (`methods.ts`, `manuscript.ts`, `map.ts`, `errors.ts` with structured `data`, `test-support.ts` and `contract.test.ts` in `packages/workbench-server/src`). The mockup to serve is `docs/design/mockups/notebook.html`; read it for the data the view needs.

## Design

- **Notebooks are `.ipynb` files, nbformat 4.** Write a small validator in this package, with no dependency. It checks:
  - `nbformat` is 4, with `metadata` and `cells`;
  - each cell has a `cell_type` of `code`, `markdown` or `raw`, and a `source` that is a string or an array of strings;
  - code cells have `outputs` and `execution_count`;
  - the output types are `stream`, `execute_result`, `display_data` and `error`.

  Unknown keys are preserved, for the same reason as the JSON Canvas validator.
- **The kernel sits behind an interface,** `Kernel { language; run(source, signal): AsyncIterable<Output> }`, injected as a server option `kernel?`.
  - **This build has no kernel and no managed environment** (decisions 10 and 12 are not built). With no `kernel`, `notebook.run` answers `{ status: "kernel_unavailable"; reason: "no managed environment or Jupyter server in this build" }`. It never spawns `python`, `jupyter` or anything else.
  - **Agent-initiated execution would need the sandbox** (decision 13). This task builds only the person's own run path, and only through an injected kernel.
- **Outputs are not artifacts yet.** *Keep output as artifact* needs a `Run` with a lockfile digest (D8), which needs the environment. List it as open; do not fake it.

## Methods (declared once in `methods.ts`, validated both ways)

- **`notebook.list`** → `{ path; cells; language?; revision }[]`.
- **`notebook.read` `{ path }`** → `{ notebook; revision; kernel: { available: boolean; language?; reason? } }`.
- **`notebook.save` `{ path; notebook; baseRevision }`**:
  - it validates first;
  - a conflict gives `conflict` with `data.revision`;
  - the write is atomic.
- **`notebook.run` `{ path; cellId }`** → `{ runId }` when a kernel exists. Outputs then stream as `notebook.output` events `{ runId; cellId; output }` and finish with `notebook.run.done` `{ runId; status: "ok" | "error" | "cancelled" }`. With no kernel it returns the `kernel_unavailable` result above.
  - Running does **not** write the file. The view saves outputs explicitly through `notebook.save`, so a person decides what is kept.
- **`notebook.cancel` `{ runId }`**.
- **Event `notebook.changed` `{ path; revision }`**, sent on save and on outside edits.

## Fixture

Extend `createFixtureProject` with `analysis/coupons.ipynb`, a Python notebook with:

- a Markdown cell;
- a code cell with a stored `execute_result` that is a small text table;
- a code cell with a stored `error` output.

It reads `data/coupons.csv`. Add that CSV if the Files fixture does not already have it.

## Tests (node:test, RED then GREEN)

- The validator: each cell kind and output kind, the error cases, and unknown keys preserved.
- Each method.
- Run, with no kernel, gives `kernel_unavailable`. Stub `child_process` and assert nothing was spawned.
- Run with a fake kernel:
  - the outputs stream in order and `done` follows;
  - cancel works;
  - an `error` output comes through;
  - the file on disk is unchanged until `notebook.save`.
- Save: conflict and an invalid notebook.
- Extend `contract.test.ts`.

## Allowed edit surfaces

packages/workbench-server/src/notebook.ts
packages/workbench-server/src/notebook.test.ts
packages/workbench-server/src/ipynb.ts
packages/workbench-server/src/ipynb.test.ts
packages/workbench-server/src/fixture.ts
packages/workbench-server/src/methods.ts
packages/workbench-server/src/server.ts
packages/workbench-server/src/contract.test.ts
packages/workbench-server/src/index.ts
odd/tasks/workbench-server-notebook.md

## Checks

From `/home/efirvida/Desktop/dev/gs-wt/notebook`:

- `node_modules/.bin/tsc --build`;
- `node --test dist/*.test.js` in `packages/workbench-server`, with 169 or more passing;
- `node_modules/.bin/biome check .`, which must stay at 0 errors, 4 warnings and 2 infos.

## Rules

- No network, models, credentials, Python or Jupyter.
- Never run `git stash`.
- Keep tool output short.
- Do not commit.
- Fill `## Observed`.

## Observed

- **RED**: with only the two test files written, `tsc --build` failed with 70 errors (`./ipynb.js` and `./notebook.js` not found, `kernel` not in `WorkbenchServerOptions`, `notebook.*` not a method name).
- **GREEN**: `tsc --build` clean. `node --test dist/*.test.js` in `packages/workbench-server`: 199 tests, 199 pass, 0 fail (was 169 or more required). `biome check .`: 0 errors, 4 warnings, 2 infos.
- **Added**: `ipynb.ts` (validator, `parseNotebook`, `serializeNotebook` with Jupyter's one-space indent, `sourceText`, `languageOf`); `notebook.ts` (service and the `Kernel` interface); the five methods and three events in `methods.ts`; `kernel?` option and wiring in `server.ts`; `Kernel`, `Notebook`, `NbCell`, `NbOutput` exported from `index.ts`; fixture `analysis/coupons.ipynb` (cells `intro`, `load`, `fit`) and `data/coupons.csv` (it did not exist), `FixtureProject.notebook`.
- **Decisions where the spec was silent**:
  - `notebook.list` rows may carry `problem` (first validation problem), as `map.list` does, so a broken notebook is shown, not dropped.
  - Cells are found by nbformat 4.5 `id`; cells without one cannot be run. `id`, when present, must be non-empty and unique.
  - Cell `metadata` is optional (checked as an object when present); notebook `metadata` is required.
  - `notebook.cancel` on an unknown or finished run is `not_found`. A kernel that ignores the abort signal cannot keep a cancelled run open (the loop races `next()` against the abort).
  - Run status is `error` if any `error` output was seen, if the kernel throws (its message is never sent), or if it yields an invalid output (that output is not sent and the run stops).
  - `notebook.save` does not create files: the target must exist (`not_found` otherwise).
- **No-spawn evidence**: the test mocks every `spawn*`/`exec*`/`fork*` function of `node:child_process` (throwing), runs with no kernel and asserts zero calls; it also asserts `notebook.ts` and `ipynb.ts` never mention `child_process`.
- **Contract**: the main test now also covers `notebook.list/read/save/run` (no kernel) and `notebook.changed`; a second test with a fake kernel covers `notebook.run/cancel` and the `notebook.output` and `notebook.run.done` events.
- **Still open**: *Keep output as artifact* (needs a `Run` with a lockfile digest, D8, which needs the environment); agent-initiated execution (needs the sandbox, decision 13); a real kernel and a managed environment (decisions 10, 12). Nothing committed.
