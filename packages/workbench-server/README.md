# @kinquiria/workbench-server

The server of the application: a Node process that owns the open project and answers typed requests from
the window. It holds no UI code and does not depend on Electron or the DOM; the same code runs under
Electron, behind HTTP for the tests, and inside unit tests.

## How it is organised

| Part | Files | What it does |
| --- | --- | --- |
| Protocol | `src/schema.ts`, `src/methods.ts`, `src/*-methods.ts`, `src/methods/`, `src/protocol.ts` | Declares every method and event with a schema. The types and the run-time validation come from the same declaration. |
| Dispatch | `src/dispatch.ts`, `src/errors.ts` | Validates a request, calls its handler, turns a refusal into an error response. |
| Composition | `src/server.ts`, `src/application.ts` | `createWorkbenchServer(options)` builds the services of one project and the table of handlers. `createApplicationServer` answers when no project is open. |
| Services | one file per domain: `library-service.ts` (put together from `library-shelves.ts`, `library-sources.ts`, `library-inbox.ts` and `library-removal.ts`), `ledger-service.ts`, `files.ts`, `notes.ts`, `notebook.ts`, `manuscript.ts`, `discover.ts`, `agent.ts`, `reader.ts`, `map.ts`, `environments.ts`, `submission.ts`, ... | The work. A service receives what it needs as arguments (paths, a clock, an HTTP client, `emit`) and returns plain data. |
| Kernel | `src/kernel.ts`, `src/kernel-sessions.ts`, `src/kernel_worker.py` | One Python process per notebook, speaking JSON lines. |
| Manuscript build | `src/manuscript-build.ts`, `src/kq-*.ts`, `src/synctex.ts`, `src/ltex-checker.ts` | LaTeX builds, the `\kq` macros, SyncTeX, grammar checking. |
| Managed programs | `src/managed-tool.ts`, `src/tectonic-tool.ts`, `src/ltex-tool.ts`, `src/pixi-tool.ts` | Downloading Tectonic, LTeX+ and pixi at the person's request, with checksums. |
| Transports | `src/transport-port.ts`, `src/transport-http.ts` | A `MessagePort` (desktop) and loopback HTTP with a token (tests, browser mode). |
| Entry points | `src/utility-entry.ts`, `src/http-entry.ts` | The process Electron starts; the HTTP server for tests and browser mode. |
| Test support | `src/fixture.ts`, `src/test-support.ts`, `src/fixtures/`, `src/*-fake.ts` | A fixture project and stand-ins for external programs. |

## Entry points

| Import | For |
| --- | --- |
| `@kinquiria/workbench-server` | `createWorkbenchServer`, `createDispatcher`, the transports. Node only. |
| `@kinquiria/workbench-server/protocol` | The message types and validators. This is what the renderer imports. |
| `@kinquiria/workbench-server/browser` | The port over which the server asks Electron's main process to fetch a page in the application's own browser session. |
| `@kinquiria/workbench-server/utility-entry` | The script Electron runs as a utility process. |

## Running it alone

```sh
pnpm --filter @kinquiria/workbench-app build
node packages/workbench-server/dist/http-entry.js --project path/to/project \
  --static packages/workbench-app/dist/renderer
```

It prints `{"origin": ..., "token": ...}`. See [Running and debugging](../../docs/guides/debugging.md#run-in-a-browser).

## Tests

```sh
pnpm --filter @kinquiria/workbench-server test
```

`src/contract.test.ts` checks every declared method and event against its schema through the dispatcher.
Each service has its own test file over a fixture project. No test reaches the network or a model: HTTP
clients, the agent and downloaded programs are replaced by recorded or fake ones.

## Read next

- [Adding a server method](../../docs/guides/adding-a-server-method.md)
- [The protocol](../../docs/reference/protocol.md)
- [ARCHITECTURE.md: how a request travels](../../ARCHITECTURE.md#how-a-request-travels)
