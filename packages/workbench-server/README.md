# @gentle-science/workbench-server

The server behind the desktop workbench (ADR-0013 decision 2). It owns everything the window does not: it reads the library, files, manuscripts, maps and notebooks of one project, and it runs the agent through a driver it is given. The window and the server speak one typed message protocol.

The server calls the library and harness packages directly. It adds no logic of its own to them.

## Transports

The same messages travel over two transports.

- **`MessagePort`, in an Electron `utilityProcess`.** `utility-entry.ts` is the entry. Electron's main process hands the server one end of a `MessageChannelMain` and the window the other. No TCP port is opened. Options: `--project <dir>` (required), `--registry <file>`, `--default-library-root <dir>`, `--agent-script <file>`.
- **Loopback HTTP and Server-Sent Events.** `transport-http.ts` serves `POST /rpc` and `GET /events` on `127.0.0.1`. It is used by the browser tests and a later web build.
  - A random token is made per launch. `/rpc` takes it as a bearer header. `/events` takes it in the query, because `EventSource` cannot set headers.
  - A request with a foreign `Host` header gets 403, and a body over 1 MiB is refused.
  - `http-entry.ts` starts it: `node dist/http-entry.js --project <dir> [--static <dir>] [--registry <file>] [--agent-script <file>]`. It prints `{ origin, token }` on one line.

Every method and event is declared once in `src/methods.ts`. The types are inferred from that table, and params, results and events are validated by schema (`schema.ts`). A refusal carries a `code` such as `invalid_params`, `not_found`, `rejected`, `conflict`, `confirmation_required` or `agent_unavailable`. A `conflict` also carries the file's current revision as `data`. Messages from system errors are never echoed.

## Method families

- **`app.*`:** `app.info` and `app.ping`.
- **`library.*`:** libraries and their resolution path, sources and source detail, same-work groups, create, register, rename, local retrieval, and `library.importFile` for BibTeX, RIS and CSL-JSON.
- **`import.folder.*`:** preview, start and cancel a folder-of-PDFs import. `tasks.list` and the `task.updated` event report its progress.
- **`discover.*`:** parse a typed query with per-provider formatting, list providers and key state (never the keys), and search. Offline, search sends nothing and says so.
- **`files.*`:** a lazy project tree with git markers, and a read by kind (text, CSV with column summaries, image, PDF size and hash). Paths are confined to the project. `files.changed` is a debounced watch.
- **`manuscript.*`:** list, read and save `.tex` files against a base revision, an outline, agent proposals and their decision (only with a person's confirmation), and a build that answers that no TeX toolchain is present.
- **`map.*`:** list, read, save and create JSON Canvas 1.0 files, with note embeds and wikilinks resolved. Unknown keys are written back as read.
- **`notebook.*`:** list, read and save `.ipynb` files (nbformat 4), run and cancel through an injected kernel.
- **`agent.*`:** status, sessions, prompt, abort, dialog answers and a transcript, over an injected driver. Trace items never name an internal agent.

Events: `library.changed`, `files.changed`, `manuscript.changed`, `map.changed`, `notebook.changed`, `notebook.output`, `notebook.run.done`, `task.updated`, `agent.item`, `agent.dialog`, `agent.state`, `app.pinged`.

## Offline and with no model

The server never needs a model or a network to start.

- **Agent.** With no driver, `agent.status` answers `available: false` with a reason and the other agent methods answer `agent_unavailable`. A session is created only when a person asks for one. `--agent-script` replays a recorded script through `ScriptedDriver`, for tests and demos. The driver package loads only in that mode.
- **Network.** The HTTP client the server uses by default refuses every request. Discovery returns *offline* results, folder import with `lookupOnline` is refused with `network_not_granted`, and nothing contacts GROBID or a provider.
- **Processes.** Without an injected kernel, `notebook.run` answers that no kernel is available. The manuscript build starts no process. Tests stub every `child_process` spawner and assert zero calls.
- **Credentials.** The `env`, `credentialsPath` and `http` options replace the process environment, the credentials file and the HTTP client. Tests pass an empty environment and a file of their own.

## Tests

From the repository root:

```sh
pnpm --filter @gentle-science/workbench-server test
```

This runs `tsc --build` and then `node --test dist/*.test.js`. Plain `node --test` also picks up the `.ts` sources and fails, so use the script. The tests need no network, key or model. They build a fixture project from library APIs only (`createFixtureProject`, exported from the package), with two named libraries and a folder of PDFs. `contract.test.ts` checks every method's real response and every event against its schema.

The UI tests that use this server over HTTP are in `tests/ui`; see [`tests/ui/README.md`](../../tests/ui/README.md).
