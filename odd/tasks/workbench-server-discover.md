# T7a: workbench-server methods for the Discover view, offline-first (ADR-0013 decisions 9, 19 and 20; ADR-0008; ADR-0010)

Work in `/home/efirvida/Desktop/dev/gs-wt/discover` (branch `feat/workbench-discover`). Add **only** server methods, in the style of the existing ones (`packages/workbench-server/src/methods.ts`, `library-service.ts`, `errors.ts`, `test-support.ts`, `contract.test.ts`). Reuse, never re-implement:

- `parseQuery` and `formatQuery` from `packages/discovery`;
- `searchProviders` and `SearchContext` from `packages/harness/src/discovery-tools.ts`;
- the harness's existing import tool, the one behind `library_import_run`. Find it with `grep -rn "library_import_run" packages/harness`. It is the one normalize → resolve → admit path.

The mockup to serve is `docs/design/mockups/discover.html`. Read it to see which data the view needs.

## Methods (declared once in `methods.ts`, validated both ways)

- **`discover.parse` `{ text }`** → `{ ok: true; query; formatted: Record<provider, string> }` or `{ ok: false; error: { message; at? } }`.
  - `query` is the typed query.
  - `formatted` is the query as each provider would receive it, through `formatQuery`.
  - A syntax error is a result, not a protocol error.
- **`discover.providers`** → one entry per connector: `{ id; name; keyed: boolean; keyState: "not_needed" | "set" | "missing"; coverage }`.
  - Read whether a key is set through the existing credentials module, without ever returning a value.
- **`discover.search` `{ query; providers: string[]; limit? }`** → `{ status: "offline" | "ok"; perProvider: { id; status: "offline" | "ok" | "error" | "inactive_no_key"; count?; reason? }[]; results: FoundWork[] }`.
  - **This build has no network grant** (ADR-0013 decision 20). The server injects an HTTP client that refuses every request without sending it.
  - Every provider then reports `offline`, with the reason *no network grant*. Keyed providers that lack a key report `inactive_no_key`.
  - The result is never an error that looks like an empty answer. Test that no socket is opened.
- **`library.importFile` `{ path; libraryId; format?: "bibtex" | "ris" | "csl-json" }`** → the import report the harness tool gives: admitted, matched existing, degraded and in conflict, each with entry ids.
  - The path is confined to the project.
  - It refuses a read-only library (`read_only_library`).
  - It emits `library.changed`.
  - It runs offline.

## Tests (node:test, RED then GREEN)

- **Parse:** a valid query, a syntax error with its position, and the formatted output per provider.
- **Providers:** key state, with no value ever present in the payload. A test plants a fake key in the environment and asserts that the payload does not contain it.
- **Search:**
  - every provider reports `offline`;
  - a keyed provider with no key reports `inactive_no_key`;
  - the refusing client counts zero sent requests.
- **Import file:**
  - a small `.bib` fixture into `thesis` gives the expected counts;
  - re-importing it matches existing entries;
  - a read-only library is refused;
  - a path outside the project is refused.
- **Contract:** extend `contract.test.ts`.

## Allowed edit surfaces

packages/workbench-server/src/discover.ts
packages/workbench-server/src/discover.test.ts
packages/workbench-server/src/fixtures/refs.bib
packages/workbench-server/src/methods.ts
packages/workbench-server/src/server.ts
packages/workbench-server/src/library-service.ts
packages/workbench-server/src/contract.test.ts
packages/workbench-server/src/index.ts
packages/workbench-server/package.json
packages/workbench-server/tsconfig.json
pnpm-lock.yaml
odd/tasks/workbench-server-discover.md

## Checks

From `/home/efirvida/Desktop/dev/gs-wt/discover`:

- `node_modules/.bin/tsc --build`;
- `node --test dist/*.test.js` in `packages/workbench-server`, with 83 or more passing;
- `node_modules/.bin/biome check .`, which must stay at 0 errors, 4 warnings and 2 infos.

## Rules

- No network, models or credentials.
- Never run `git stash`.
- Keep tool output short.
- Do not commit.
- Fill `## Observed`.

## Observed

Observed (2026-10-26, T7a, not committed):

- RED: with `discover.test.ts` and `fixtures/refs.bib` written first, `tsc --build` failed with 69 errors (no `./discover.js`, no `discover.*` or `library.importFile` methods, no `http` server option).
- GREEN: `tsc --build` clean; `node --test dist/*.test.js` in `packages/workbench-server`: 96 tests, 96 pass (83 before, 13 new in `discover.test.ts`; `contract.test.ts` extended in place, not counted as new tests); `biome check .`: 0 errors, 4 warnings, 2 infos.
- Spec deviations, all forced:
  - **Import path.** The harness's `importRun` (behind `library_import_run`) reads a saved discovery run, not a `.bib`, RIS or CSL-JSON file, and the harness is outside the allowed surfaces. `library.importFile` therefore calls the same library path `importRun` calls (`ingest` then `admitImport`, batches of 25), confined with the harness's `workspacePath`.
  - **Import actor.** The import is attributed to `app:workbench`, not `agent:harness`, because a person starts it.
  - **`discover.parse` and `formatQuery`.** `formatQuery` gives one text for all providers. `formatted` therefore lists only the providers whose `translate` accepts the query. The rest go in an added optional `unsupported: Record<provider, reason>`; nothing is approximated.
  - **Syntax-error position.** `parseQuery` reports a position only for "unexpected character at N". `at` is derived from the text for an unterminated quote, an unmatched parenthesis and an unexpected end. It is absent for an unexpected operator.
  - **Report shape.** `library.importFile` returns `{ importIds, format, entries, admitted, matched, degraded, conflicts: {pendingId, reason}[], problems }`, with source ids.
    - `degraded` means an admitted or matched entry with no abstract (metadata only).
    - It overlaps `admitted` and `matched`, as in the mockup's counts.
- Offline: `refusingHttp()` throws a `BudgetExceededError` subclass ("no network grant"). `runDiscovery` ends a provider's attempt on it at once, with no retry or backoff sleep. Test counts `sent === 0`, `refused === 5`, and stubs `fetch` and `net.Socket.connect`.
- Server options added: `env`, `credentialsPath`, `http`. Defaults: `process.env`, `GENTLE_SCIENCE_CREDENTIALS` or the user config dir, a refusing client.
- `contract.test.ts` points `GENTLE_SCIENCE_CREDENTIALS` at a temp path so no test reads the person's own credentials file.
- Dependency: `@gentle-science/discovery` added to the package and its tsconfig references (`pnpm install --offline`).
- Not done: `coverage` per provider is a short fixed text (the connectors declare none). An import is not serialised with a running folder import of the same library.
