# Architecture

Kinquiria is a desktop application for research, written in TypeScript. An Electron window (React) talks to a
server that runs in a separate process on the same computer. The server reads and writes the files of one
project and of the person's libraries, and it runs an optional AI agent. Nothing is stored on a remote server.

This document describes the code as it is. The reasons behind each choice are in the decision records under
[`docs/decisions/`](docs/decisions/README.md); they are cited here as ADR-NNNN.

## Contents

1. [The packages](#the-packages)
2. [How a request travels](#how-a-request-travels)
3. [The protocol and refusals](#the-protocol-and-refusals)
4. [Where data lives](#where-data-lives)
5. [The agent](#the-agent)
6. [The interface](#the-interface)
7. [Security boundaries](#security-boundaries)
8. [Design rules](#design-rules)

## The packages

The repository is a pnpm workspace of twelve packages under `packages/` and one test package, `tests/ui`.
An arrow means "depends on". There are no cycles, and a lower package never imports a higher one.

```mermaid
graph TD
  app[workbench-app<br/>Electron + React] --> server[workbench-server<br/>protocol + services]
  app --> formats
  app --> library
  server --> harness[harness<br/>agent tools]
  server --> driver[driver<br/>agent sessions]
  server --> discovery
  server --> writing
  server --> compute
  server --> library
  server --> ledger
  server --> formats
  server --> core
  harness --> discovery
  harness --> writing
  harness --> compute
  harness --> library
  harness --> ledger
  harness --> formats
  harness --> core
  cli --> ledger
  cli --> writing
  writing --> library
  writing --> ledger
  writing --> formats
  writing --> core
  discovery --> library
  library --> ledger
  library --> core
  compute --> ledger
  ledger --> core
```

`core`, `formats` and `driver` depend on no other package of the workspace.

| Package | Owns | Entry |
| --- | --- | --- |
| `core` | The shared contracts: entity kinds, the event envelope, checks, locators, references, proposals, and the layout of a project on disk. Types and validation only. | `packages/core/src/index.ts` |
| `formats` | File formats with no I/O: format ids and sniffing, CSV with byte-exact edits, LaTeX outline and grammar, chart files, text anchors. Runs in Node and in the browser. | `packages/formats/src/index.ts` |
| `ledger` | The record of claims, evidence, checks and runs: readable entity files, an append-only event log, recoverable transactions, lineage and impact queries. | `packages/ledger/src/index.ts` |
| `library` | Libraries of references: import (BibTeX, RIS, CSL-JSON, provider payloads), identity and duplicates, full texts as hashed files, text retrieval, keywords and taxonomy, annotations, bibliometrics. | `packages/library/src/index.ts` |
| `discovery` | Literature providers behind one `Connector` interface, a typed boolean query, credentials, full-text acquisition. | `packages/discovery/src/index.ts` |
| `writing` | Manuscripts tied to the ledger: values and citations resolved from recorded revisions, BibTeX generation, checks before submission, voice measures. | `packages/writing/src/index.ts` |
| `compute` | Runs of commands: grants, a local sandbox, environment descriptions, the isolation that was in force. | `packages/compute/src/index.ts` |
| `driver` | Agent sessions: an adapter over the Pi SDK, a scripted driver for tests, an Agent Client Protocol driver, the confirmation types. | `packages/driver/src/index.ts` |
| `harness` | What the agent can do: tools (as Pi extensions), their manifests, the helper roles, review lenses, PDF text extraction, embeddings, the application's folders. | `packages/harness/src/index.ts`, `packages/harness/extensions/` |
| `workbench-server` | The server: the protocol, one service per domain, the composition root, two transports. | `packages/workbench-server/src/server.ts` |
| `workbench-app` | The desktop application: Electron main process, preload, and the React renderer. | `packages/workbench-app/src/main/main.ts`, `src/renderer/main.tsx` |
| `cli` | The `research` command: `check`, `handoff` and `build` over an existing ledger. | `packages/cli/src/bin.ts` |

A longer table, with tests, is in [`docs/reference/packages.md`](docs/reference/packages.md).

### Why the split

- `core` and `ledger` have no network client, no model and no heavy dependency. Everything depends on them,
  so they change rarely.
- `formats` is pure so that the server and the renderer choose a viewer and edit a file with the same code.
- The server holds all file access. The renderer never touches the disk; from the server it imports the
  protocol (`@kinquiria/workbench-server/protocol`) and nothing else.
- `harness` and `driver` are separate so that the tools can be tested without a model, and a session can be
  replayed from a script without the tools.

## How a request travels

```mermaid
sequenceDiagram
  participant V as View (React)
  participant B as bridge (useRequest)
  participant P as preload / HTTP transport
  participant D as dispatcher
  participant S as service
  participant K as package (library, ledger, ...)
  V->>B: useRequest("reader.open", params)
  B->>P: request(method, params)
  P->>D: { id, method, params }
  D->>D: validate params against the schema
  D->>S: table["reader.open"](params)
  S->>K: read or write files
  K-->>S: result
  S-->>D: result or refusal
  D-->>P: { id, ok, result | error }
  P-->>B: value or typed error
  B-->>V: data, error, loading
  S--)P: event { event, data }
  P--)V: useEvent("annotations.changed", reload)
```

1. **A view asks.** A React component calls `useRequest(method, params)` or `bridge.request(...)` from
   `packages/workbench-app/src/renderer/bridge/bridge.tsx`. Method names and their types come from the
   server's method table, so a wrong name or parameter does not compile.
2. **The transport carries it.** In Electron, the preload script
   (`packages/workbench-app/src/preload/preload.cts`) exposes `window.workbench` with two functions,
   `request` and `subscribe`, and posts the message over a `MessagePort`. In browser mode
   (`src/renderer/transport.ts`) the same message goes to `POST /rpc` and events arrive as Server-Sent
   Events. A few requests never reach the server: native dialogs, the clipboard and window control are
   answered by Electron's main process.
3. **The server runs in its own process.** Electron's main process forks
   `packages/workbench-server/src/utility-entry.ts` as a `utilityProcess` for the open project and hands one
   end of a `MessageChannelMain` to the window. No TCP port is opened. With no project open, the same entry
   starts a smaller server (`createApplicationServer` in `application.ts`) that answers settings and
   providers, so Welcome and Settings work before the first project exists.
4. **The dispatcher checks it.** `createDispatcher` in `src/dispatch.ts` parses the envelope, looks the
   method up in the table, validates the parameters against the method's schema and calls the handler.
5. **A service does the work.** `createWorkbenchServer` in `src/server.ts` is the composition root: it builds
   one service per domain (`createLibraryService`, `createReaderService`, `createNotesService`, ...) and a
   table that maps each method name to a service function. The services call the domain packages.
6. **Events go back.** A service calls `emit({ event, data })`. Every subscriber receives it; views
   subscribe with `useEvent(name, handler)` and usually reload what they show.

## The protocol and refusals

Every method and event is declared once, in `packages/workbench-server/src/methods.ts` and the
`*-methods.ts` files beside it. A declaration is a pair of schemas written with the small schema language of
`src/schema.ts`:

```ts
"reader.read": {
  params: object({ handle: nonEmpty(), offset: int(), length: int() }),
  result: object({ offset: int(), length: int(), data: str() }),
},
```

The TypeScript types (`Methods`, `Events`) are inferred from these schemas, and the same schemas validate
parameters, results and events at run time. Objects are strict: an unknown field is an error.

A request is `{ id, method, params }`. A response is `{ id, ok: true, result }` or
`{ id, ok: false, error }`. An event is `{ event, data }`.

A **refusal** is an error the person can act on. Services throw it with
`refusal(code, sentence, values)` from `src/errors.ts`:

```ts
throw refusal("not_found", "unknown source: {ref}", { ref: qualifiedRef });
```

- `code` is part of the protocol (`not_found`, `rejected`, `conflict`, `invalid_params`, ...). Clients act on
  the code, never on the text.
- The sentence is a literal with `{names}`. It travels with its values, so the interface can write it in the
  person's language. A script collects every such sentence from the server's source into the translation
  catalog (ADR-0076).
- Any other exception becomes `internal` with a fixed message. The thrown text never leaves the server,
  because it can carry paths.

See [`docs/reference/protocol.md`](docs/reference/protocol.md) for the families of methods.

## Where data lives

### A project is a folder

A project is any folder that holds `.kinquiria/project.yaml`. The person's own files (data, notebooks, the
manuscript, PDFs) live in the folder as they like. Everything the application keeps lives under the hidden
folder `.kinquiria/` (ADR-0067):

```text
my-project/
  .kinquiria/
    project.yaml        the descriptor: name, libraries, locations (ADR-0025)
    ledger/             claims, evidence, checks, runs
    library/            the project's default library
    notes/              notes and references, one Markdown file each
    proposals/          changes the agent proposed, and the decisions on them
    comments/  history/  reviews/  submission/  ...
    settings.json       settings of this project
  analysis/  data/  manuscript/  maps/     defaults for new files; the person may use any folders
  artifacts/            kept figures and tables
```

One module knows these names: `packages/core/src/layout.ts`. Code asks `layoutPath(root, "notes")` and
never writes `.kinquiria/notes` as a string. The file methods refuse any path inside `.kinquiria/`, and the
agent's file tools do too. The full list is in
[`docs/reference/project-layout.md`](docs/reference/project-layout.md).

### The application's own folders

Outside any project the application keeps two folders (`packages/harness/src/app-folders.ts`):

- **Configuration**, in the operating system's place for it (`~/.config/kinquiria` on Linux): settings,
  model providers, the credentials file, the agent runtime's folder, Electron's own state.
- **Data**, `~/.kinquiria`: the person's libraries and their registry, the list of recent projects, Python
  environments, the embedding model, and the programs the application downloads (Tectonic, pixi, a grammar
  checker).

`KINQUIRIA_HOME` puts both in one folder; tests use it so that they never touch a person's settings.

### Libraries

A library is a folder of JSON records plus the files of the full texts, stored once each under a name that is
their SHA-256 hash (`library/blobs/`). Libraries are named and registered (ADR-0009); a project selects
which ones it uses. The vocabulary (keywords, concepts, taxonomy) belongs to the library (ADR-0038).

Every reference enters through one path, normalize, resolve, admit (ADR-0005): a duplicate is detected
before it is stored, and an ambiguous match stays pending for a person to decide.

### The ledger

The ledger (`packages/ledger/src/engine.ts`) keeps claims, evidence links, checks and runs:

- one readable JSON file per entity, which is the authority;
- `ledger/events.jsonl`, an append-only history, one event per line. A correction is a new event;
- `ledger/revisions/`, the exact bytes of every admitted revision, by hash;
- `ledger/journal/`, `staging/` and `snapshots/`, which make each write a transaction that can be recovered
  after an interruption.

One writer at a time: a second writer is refused, not merged. If someone edits an entity file by hand, the
ledger reports the drift; it does not overwrite either side (ADR-0002).

### Derived indexes

Anything that can be rebuilt from the records is an index, never an authority: the ledger's index
(`ledger/index/`), the retrieval index of a library (SQLite FTS5, with optional vectors), the vocabulary
index (ADR-0039). Deleting one loses nothing; it is built again.

## The agent

The agent is optional. With no model configured, every view still works.

```mermaid
graph LR
  UI[Agent view] -- agent.* methods --> AS[agent service<br/>workbench-server/src/agent.ts]
  AS --> DR[driver<br/>SdkDriver / ScriptedDriver]
  DR --> PI[Pi SDK session]
  PI --> EXT[harness extensions<br/>tools]
  EXT --> PKG[library, ledger, discovery, writing, compute]
  EXT -- ui.confirm --> DR
  DR -- onDialog --> AS
  AS -- agent.dialog event --> UI
```

- **Sessions.** `packages/workbench-server/src/agent.ts` creates sessions through a `PiDriver`
  (`packages/driver/src/drivers.ts`). `SdkDriver` wraps the [Pi](https://github.com/badlogic/pi-mono) coding
  agent SDK; `ScriptedDriver` replays a recorded script, which is how the tests and `pnpm ui --agent` run
  without a model.
- **Tools.** The agent's abilities are Pi extensions in `packages/harness/extensions/*.js`. Each file
  registers tools whose logic is a typed function in `packages/harness/src/`. The model first sees only
  `capability_search` and `capability_describe`; describing a capability enables its tool, which keeps the
  model's context small (`packages/harness/src/exposure.ts`, `manifests.ts`).
- **It proposes, a person confirms.** A tool that would change the research record (promote a claim, retract
  a source, merge keywords, admit a reference) calls `ctx.ui.confirm(...)`. The driver turns that into a
  dialog request, the server emits `agent.dialog`, and the interface shows a card with the change. Without an
  interactive session such a tool refuses. Changes to the person's files (a note, a manuscript, a map) are
  written as **proposals** under `.kinquiria/proposals/`, bound to the revision the agent read; a stale
  proposal is never applied (ADR-0013 decision 4, ADR-0046).
- **Permissions.** Running a notebook cell, editing one, running a command or reaching a site asks first. The
  person may tick "Don't ask again" for one notebook, the project or everywhere (ADR-0052).
- **Helper roles.** The session can hand work to helpers defined in `packages/harness/agents/` (`scout`,
  `reader`, `analyst`, `writer`, `reviewer`, `judge`). The interface never names them: it shows one agent and
  what it is doing. Settings choose a model per kind of work (ADR-0078). An important result can go before a
  panel of reviewers that do not see each other's reports (ADR-0079).
- **Grounding.** In a grounded conversation the session is given the project's retrieval tools and each
  citation is resolved by the server to a passage (ADR-0029). "No evidence found" is a valid answer.

## The interface

The renderer is in `packages/workbench-app/src/renderer/`.

| Folder | What is in it |
| --- | --- |
| `views/` | One folder per place of the application: `library`, `discover`, `systematic`, `reader`, `notes`, `map`, `notebook`, `scripts`, `analysis`, `environments`, `ledger`, `files`, `agent`, `settings`, `startup`, `setup`. |
| `viewers/` | One folder per kind of file that Files can open: `text`, `markdown`, `manuscript`, `csv`, `chart-data`, `image`, `pdf`, `media`, `hdf5`, `notebook-preview`, `map-preview`, `binary`, `facts`. `viewers/index.ts` is the only list. |
| `ui/` | Shared components: `Menu`, `Modal`, `Tabs`, `Splitter`, `TextEditor` (Monaco), `Markdown`, `Icon`, `StatusBar`. `ui/` never imports from `views/`. |
| `bridge/` | `useRequest`, `useEvent`, the typed error, a cache of per-project answers. |
| `shell/` | The command palette, notifications, toasts. |
| `i18n/` | Lingui set-up and the catalogs `locales/en.po` and `locales/es.po`. |
| `appearance/` | Editor colour schemes and text size (ADR-0065). |

- **Routing** is by URL hash (`#/library`, `#/files`, ...), declared in `src/renderer/route.ts`. The activity
  bar has six places and Settings (`ui/ActivityBar.tsx`, ADR-0075).
- **Files and viewers.** The server reads a file with `files.read2`, which answers its format and which
  viewer opens it. `@kinquiria/formats` holds the format table; the renderer loads a viewer's code only when
  a file of its format is opened (ADR-0060).
- **Translations.** Text is written in English in the code with Lingui macros (`t`, `<Trans>`, `msg`) and
  translated in `.po` files. English and Spanish ship. See
  [`docs/guides/translations.md`](docs/guides/translations.md).
- **Themes.** Light, dark or the system's. Colours are CSS custom properties defined in
  `docs/design/tokens.css`; the UI tests reject a literal colour in the shipped CSS.

### The mockups are the specification

`docs/design/mockups/` holds a static HTML mockup for every screen. They are not illustrations:

- the application's stylesheet imports the mockups' CSS directly (`src/renderer/app.css`), so the look has
  one source;
- a test, the **parity gate** (`tests/ui/src/parity.spec.ts`), opens each screen of the application and its
  mockup, lists the landmarks, controls, headings and icons of both from the accessibility tree, and fails on
  anything missing or extra;
- a difference that a decision record allows is listed in `tests/ui/parity-allowlist.json` with that record.

So a change to a screen starts with its mockup. Nothing is drawn that does not work: an element whose
function is not built is left out and listed in the allowlist; one that is built but cannot work now (no
network, no model) is drawn unavailable with the reason in words (ADR-0075).

## Security boundaries

- **The renderer has no Node.** `contextIsolation` and `sandbox` are on and `nodeIntegration` is off
  (`src/main/main.ts`). The preload exposes exactly `request` and `subscribe`. Every permission request is
  denied, and opening a window or navigating away from the application's page is handled by the main
  process, never by the page.
- **Content Security Policy** (`src/renderer/index.html`): scripts, workers and fonts only from the
  application itself; images and media also from `kq-file:`, a private scheme through which the main
  process streams the project's files; no remote origin at all.
- **Paths are confined.** Every file method resolves the path against the project root, refuses a NUL byte,
  a path that escapes the project and a symbolic link, and refuses the `.kinquiria/` folder
  (`workspacePath` in `packages/harness/src/pdf.ts`, `confine` in the server's services).
- **No network unless asked.** A server built without options refuses every outgoing request
  (`refusingHttp`). Only the application's entry points pass a real HTTP client, and it is used for explicit
  actions: a search, a download, a look-up. The UI tests abort every request outside the loopback address.
- **Credentials.** Keys of literature providers are stored in a file readable only by its owner (directory
  mode 700, file 600) or read from the environment. Only a fixed list of names is accepted
  (`packages/discovery/src/credentials.ts`). A key is never written to a record, a log or an error, and the
  model never sees one: a tool names the credential and a person types the value.
- **Browser mode** binds to `127.0.0.1`, requires a random token per launch and rejects a foreign `Host`
  header (`packages/workbench-server/src/transport-http.ts`).
- **Commands the agent runs** go through a sandbox (`packages/compute/src/local.ts`, bubblewrap on Linux),
  and the run records which isolation was in force. A run whose isolation is unavailable fails; it is not
  run unprotected (ADR-0042). The notebook's Python kernel is not sandboxed: it runs the person's own code in
  the project's environment (ADR-0044, ADR-0061).

## Design rules

| Rule | Decided in |
| --- | --- |
| There is no global "verified". A check has one dimension (locator validity, semantic support, execution reproduction, methodological assessment), one subject revision and one outcome (`pass`, `fail`, `inconclusive`, `not_run`). Nothing combines them. | ADR-0001 |
| Records are readable files plus an append-only log. Indexes are derived and can be rebuilt. | ADR-0002, ADR-0039 |
| One ingestion path for every reference; ambiguity stays visible and pending. | ADR-0005 |
| Evidence points at an exact place in an exact file revision, with a W3C Web Annotation selector. The quote is evidence, not the address. | ADR-0006 |
| Retrieval is not support: finding a passage does not say that it backs a claim. | ADR-0007 |
| Providers are connectors behind one interface; credentials never reach a record or the model. | ADR-0008 |
| The desktop shell is Electron; the server is a utility process joined by a `MessagePort`. | ADR-0013 |
| The agent proposes and a person decides; a confirmation shows the change it asks for. | ADR-0013, ADR-0046, ADR-0052 |
| UI tests are deterministic: no model, no network, a scripted agent, both themes. | ADR-0015 |
| A project file opens in one viewer per type and is edited through one shared buffer. | ADR-0060 |
| Environments are made with pixi and notebooks run in them. | ADR-0061 |
| A note is a typed reference to something (a passage, a figure, a cell, a file) with the person's words. | ADR-0063 |
| The application keeps its files in one hidden folder of the project. | ADR-0067 |
| The mockups are the specification; nothing dead is drawn. | ADR-0075 |
| The interface can be translated, including the server's sentences. | ADR-0076 |

## Where to go next

- [`CONTRIBUTING.md`](CONTRIBUTING.md): set-up, commands, what a pull request must show.
- [`docs/guides/`](docs/README.md#guides): step-by-step guides for common changes.
- [`docs/reference/`](docs/README.md#reference): packages, project layout, protocol, environment variables,
  glossary.
