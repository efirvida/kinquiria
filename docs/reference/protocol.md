# The protocol

The window and the server speak one protocol of typed messages. It is declared in
`packages/workbench-server/src/` and is the only way the interface reaches data.

For a walk through one request see [ARCHITECTURE.md](../../ARCHITECTURE.md#how-a-request-travels); to add a
method see [Adding a server method](../guides/adding-a-server-method.md).

## Messages

Three shapes (`protocol.ts`):

```ts
// request, from the window
{ id: string, method: string, params: object }

// response, from the server
{ id: string, ok: true, result: unknown }
{ id: string, ok: false, error: { code: string, message: string, data?: object, said?: { text, values } } }

// event, from the server, to every subscriber
{ event: string, data: object }
```

`PROTOCOL_VERSION` is `1`. `app.info` returns it.

## Declaring methods and events

A method is an entry of the `METHODS` table: a name and two schemas.

```ts
"reader.read": {
  params: object({ handle: nonEmpty(), offset: int(), length: int() }),
  result: object({ offset: int(), length: int(), data: str() }),
},
```

An event is an entry of the `EVENTS` table: a name and the schema of its data.

```ts
"library.changed": object({ libraryId }),
```

| File | What it holds |
| --- | --- |
| `schema.ts` | The schema language: `str`, `nonEmpty`, `int`, `num`, `bool`, `lit`, `oneOf`, `array`, `record`, `nullable`, `object(required, optional)`, `anything`. One declaration gives the TypeScript type and the run-time check. |
| `methods.ts` | The `METHODS` and `EVENTS` tables, put together from the families, and the types read from them. |
| `<family>-methods.ts` | The methods and events of one family and the schemas only it uses (for example `reader-methods.ts`, `ledger-methods.ts`). |
| `common-schemas.ts` | The few schemas that several families share. |
| `methods/project.ts` | The methods about opening and creating projects. |
| `protocol.ts` | The message shapes, `validateParams`, `validateResult`, `validateEvent`, and the `WorkbenchBridge` interface that both transports implement. This is what the renderer imports. |
| `dispatch.ts` | `createDispatcher`: parses a request, validates its parameters, calls the handler, turns a thrown refusal into an error response. |
| `errors.ts` | `MethodError`, `refusal`, `InvalidParams`. |

The types `Methods` and `Events` are inferred from the tables. Nothing is written twice.

## Validation

- **Parameters** are validated by the dispatcher before the handler runs. Objects are strict: an unknown
  field is `invalid_params`.
- **Results and events** are validated in the tests: `contract.test.ts` sends real requests through the
  dispatcher over a fixture project and checks every result and every emitted event against its schema.
- **The table of handlers** in `server.ts` is typed from `Methods`, so a declared method with no handler, or
  a handler with the wrong parameter type, does not compile.

## Errors

| Code | Meaning |
| --- | --- |
| `invalid_request` | The envelope is malformed (no `id`, no `method`). |
| `unknown_method` | No such method. |
| `invalid_params` | The parameters do not fit the schema, or a value is out of range. |
| `not_found` | What was named does not exist. |
| `rejected` | The domain refused the operation; the message says why. |
| `conflict` | The file changed since the revision the client holds. `data.revision` is the current one. |
| `read_only_library` | A write to a library that is read-only. |
| `confirmation_required` | The action needs an explicit confirmation from the person. |
| `agent_unavailable`, `model_not_chosen` | No agent is connected, or no model was chosen for it. |
| `network_not_granted`, `offline` | The action needs the network and it was not granted or is not there. |
| `no_project` | The method needs an open project. |
| `closed` | The server is shutting down. |
| `internal` | Anything unexpected. The message is always `internal error`; the real one is not sent. |

A few methods have codes of their own (`duplicate_keyword`, `project_changed`, `invalid_query`, ...),
documented beside their schema.

A client acts on `code` and `data`, never on `message`. The message is for the person; when `said` is
present the interface writes that sentence in the person's language
([Translations](../guides/translations.md#sentences-that-the-server-writes)).

Saves use optimistic concurrency: a read returns a `revision`, a save sends it back, and a mismatch is a
`conflict` that the interface shows as a choice, never a silent overwrite.

## Transports

| Transport | File | Used by |
| --- | --- | --- |
| `MessagePort` | `transport-port.ts`, started by `utility-entry.ts` | The desktop application. The server is an Electron utility process; no TCP port is opened. |
| Loopback HTTP | `transport-http.ts`, started by `http-entry.ts` | The UI tests and browser mode. `POST /rpc` with a bearer token, `GET /events` as Server-Sent Events, `GET /files/<path>` to stream a project file. Bound to `127.0.0.1`; a foreign `Host` is refused. |

Some requests of the desktop application are answered by Electron's main process and never reach the
server: the native file and folder dialogs (`dialog.*`), `shell.*`, `clipboard.writeImage`, `window.*`, and
the eight project methods that open, create, migrate and switch projects (`project.open`, `project.create`,
...). They are listed in `packages/workbench-app/src/preload/preload.cts` and
`src/methods/project.ts`.

## The families of methods

At the time of writing the tables declare **466 methods** in 44 families and **45 events**. To count them
again after a build:

```sh
node -e 'import("./packages/workbench-server/dist/methods.js").then((m) => console.log(Object.keys(m.BRIDGE_METHODS).length, Object.keys(m.BRIDGE_EVENTS).length))'
```

| Family | Methods | What it is for | One example |
| --- | --- | --- | --- |
| `library.*` | 59 | Libraries, references, merges, full texts, retrieval, bibliometrics | `library.sources` |
| `manuscript.*` | 41 | LaTeX files: read and save, outline, build, SyncTeX, grammar, comments and suggestions | `manuscript.build` |
| `discover.*` | 25 | Literature search: parse a query, providers, runs, results, citations | `discover.run` |
| `agent.*` | 20 | Sessions, prompts, dialogs, transcript, memory | `agent.prompt` |
| `notebook.*` | 19 | Notebooks: read, save, run cells, kernel, variables, kept outputs | `notebook.run` |
| `reviews.*` | 18 | Panel reviews of a result | `reviews.create` |
| `project.*` | 16 | Open, create and migrate a project; project-wide views | `project.prepare` |
| `keywords.*` | 16 | Keywords of the project and where each comes from | `keywords.provenance` |
| `notes.*` | 16 | Notes: list, read, write, tags, sharing | `notes.write` |
| `systematic.*` | 18 | Systematic reviews: protocol, screening, extraction, flow, report | `systematic.decide` |
| `taxonomy.*` | 15 | Themes of a library and proposals for them | `taxonomy.get` |
| `ledger.*` | 15 | Claims, evidence, checks, records | `ledger.claims` |
| `vocabulary.*` | 14 | Concepts and the vocabulary of a library | `vocabulary.concepts.list` |
| `files.*` | 13 | The project tree, reading and writing files, search | `files.read2` |
| `environments.*` | 13 | Python environments made with pixi | `environments.create` |
| `console.*` | 13 | The console of a script: run, input, variables | `console.run` |
| `submission.*` | 11 | Checks before submitting a manuscript, its letter to the editor and the answer to its reviewers | `submission.check` |
| `settings.*` | 9 | Settings of the person and of the project | `settings.set` |
| `import.*` | 8 | Import of a folder of PDFs | `import.folder.pick` |
| `imports.*` | 8 | Documents waiting for review before they enter a library | `imports.promote` |
| `history.*` | 8 | Versions of the project's texts | `history.restore` |
| `providers.*` | 7 | Model providers: connect, test, sign in | `providers.connect` |
| `map.*` | 7 | Maps (JSON Canvas) | `map.save` |
| `scripts.*` | 7 | Analysis scripts and their runs | `scripts.run` |
| `problems.*` | 6 | Open problems of a field | `problems.list` |
| `voice.*` | 6 | The writing voice learned from the person's texts | `voice.learn` |
| `plugins.*` | 6 | Plugins of the agent runtime | `plugins.install` |
| `charts.*` | 6 | Data read from the drawing of a chart | `charts.create` |
| `figures.*` | 5 | A figure of several panels: its file, its pictures and its words | `figures.make` |
| `review.*` | 6 | Sending a manuscript for review and receiving it back | `review.prepare` |
| `reader.*` | 9 | The PDF reader: open, read bytes, objects on a page, extract a table or an equation, read the text of a scan | `reader.open` |
| `annotations.*` | 3 | Highlights and notes on a PDF | `annotations.list` |
| `sources.*` | 3 | Keys of literature providers (names and state, never values) | `sources.credentials.set` |
| `crate.*` | 1 | Whether the files of a data package (RO-Crate) are as they were when it was made | `crate.check` |
| `hdf5.*` | 3 | What an HDF5 file holds, a page of one of its tables, and the attributes of a table | `hdf5.window` |
| `disk.*`, `routing.*`, `app.*` | 2 each | Disk use; which model does which kind of work; information about the server | `app.info` |
| `usage.*`, `startup.*`, `pictures.*`, `tables.*`, `references.*`, `tasks.*`, `work.*` | 1 each | Model usage; readiness at start; pictures; tables; references; background tasks; what ended lately | `tasks.list` |

## Events

Most events are named `<family>.changed` and tell views to reload: `library.changed`, `files.changed`,
`ledger.changed`, `notebook.changed`, `manuscript.changed`, `annotations.changed`, `project.changed`, and
so on. The others carry a stream:

| Event | Carries |
| --- | --- |
| `task.updated` | The progress of a background task (an import, a download). |
| `agent.item`, `agent.state`, `agent.dialog`, `agent.scope` | The agent's trace, its state, a question for the person. |
| `notebook.output`, `notebook.run.done`, `notebook.input.request`, `notebook.kernel` | What a running cell prints, and the kernel's state. |
| `console.entry`, `console.output`, `console.kernel` | The same for a script's console. |
| `discover.progress` | The progress of a search, per provider. |
| `project.preparing` | The stages of opening a project. |
| `project.renamed` | The new title of the project. |

Subscribe in the renderer with `useEvent(name, handler)`.
