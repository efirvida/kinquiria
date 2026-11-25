# ADR-0060 — The project file is the unit of work: one document host, formats on the server, viewers in the app

**Date:** 2026-11-03
**Status:** Accepted by the owner, 2026-11-25. Proposed on 2026-11-03 (the owner's requests of 2026-11-03: the Files view is read-only and must be editable; Monaco replaces CodeMirror for text; each type has its own viewer; unknown non-binary files are text; other binaries open in the system application; the CSV viewer can draw a chart; Markdown has a WYSIWYG mode; the Manuscript view folds into Files; the researcher, not the app, decides the folder structure)
**Implementation:** S1, S2 and S4 of the plan are built (2026-11-25), server side only; the renderer is untouched. The Accepted status is the owner's of 2026-11-25. The rest (S3, S5, R*, U*, A*) is not started, and the editing UIs still wait for the owner's mockups.
- **`packages/formats`** (`@kinquiria/formats`, no Node I/O): `FormatId`, the extension table, `sniff`, `formatOf`, `candidatesOf`, `mediaTypeOf`, `validateContent`, the CSV document (`parseCsvDocument`, `serializeCsvDocument`, `applyCellEdits`), the summaries, and the LaTeX outline. The notebook and canvas validators stay in the server and are passed to `validateContent`, because this package cannot import the server.
- **`files.read2` is a new method name**, not a `version` parameter. `files.read` keeps its `kind`-tagged result and is unchanged, so no renderer code changes until R2 moves `useFile` and then deletes `files.read` (the name `files.read2` goes with it, or is kept as the only one, the owner's call at R2). Its result is told apart by `format`, each with typed `facts`: `latex {outline, title?}`, `csv {delimiter, columns, totalRows, summary}`, `ipynb {cells, language?, problem?}`, `canvas {nodes, edges, problem?}`, `pdf {byteHash}`. `content` is `{text}`, or `{json}` for a valid notebook or canvas; an invalid one keeps its text and says why in `facts.problem`. `maxBytes` defaults to 2 MB (the edit size) and a larger file has no `content` and a `limit` with its reason in words; a CSV up to 16 MB still has its facts.
- **`workbench-server/src/documents.ts`** holds the one `revisionOf`, the one atomic write (`commit`: size, then revision, then temporary file and rename, then announce) and the one creation (`writeNew`: written whole, then linked in). `files.write|create|rename|delete` are in it. `files.delete` takes `revision` as optional: it is required for a file and not used for an empty directory. A refusal never echoes file content or a path outside the project.
- **Confinement of the mutating methods** is stricter than the reads: besides `workspacePath`, the path must stay inside the project (the harness also admits the library roots), outside `.git`, and outside `ledger/journal`. The project folder itself cannot be renamed or deleted.
- **`files.changed` carries `revisions`** for what the document service changed (`absent` for a path that is gone, the form the notebook watcher already used). It is emitted from the one callback in `server.ts`, which also emits `manuscript.changed`, `map.changed` or `notebook.changed` by extension. The three services still emit their typed event for a change seen only by the watcher.
- **The three aliases** (`manuscript.save`, `map.save`, `notebook.save`) keep their validation and their own refusals and then call `documents.commit`, which is also the end of `files.write`. They are not routed through `files.write` itself, because that would change their errors (`not a .tex file`, `params.canvas: …`). Their server tests pass unchanged.

**Refines:** [ADR-0013](0013-desktop-workbench.md) decision 11 (viewers are plugins by media type) and decision 15 (ECharts for charts, three.js only in viewer plugins). **Supersedes, when step 5 lands:** ADR-0013 decision 5 in its choice of CodeMirror 6.
**Related:** [ADR-0006](0006-structural-locators.md) (locators); [ADR-0013](0013-desktop-workbench.md) decisions 4 (agent writes are proposals), 8 (anchored notes), 9 (charts carry their denominator), 10 (the file on disk is the only truth); [ADR-0030](0030-one-notes-space-tagged-by-vocabulary-and-free-tags.md); [ADR-0052](0052-agent-notebook-changes-ask-with-a-remembered-choice.md); [ADR-0056](0056-pdf-reader-and-annotations.md).

## Context

The researcher builds their work out of project files: data, notes, manuscripts, notebooks, maps, figures, papers. Every tool of the app (library, agent, notebook kernel, ledger) ends up reading or writing one of those files. This ADR therefore decides the centre of the app, not one view.

What the code has today (2026-11-03):

- **Four document stacks that repeat each other.** `manuscript.*`, `map.*` and `notebook.*` each have their own `list`, `read`, `save` against a `baseRevision`, a `changed` event, a route and a view. `revisionOf` (`sha256:` of the bytes) is copied in `manuscript.ts`, `map.ts` and `notebook.ts`, and so is the temp-file-and-rename write. `files.*` has `tree`, a read-only `read` and `changed`.
- **`files.read` is a closed union** (`text | csv | image | pdf | binary`) decided by extension in `files.ts`. Images travel as base64 data URLs (5 MB cap). The Reader already reads a PDF in base64 chunks (`reader.open`, `reader.read`).
- **The renderer chooses and draws in one `switch`** (`views/files/FileViewer.tsx`).
- **Two kinds of agent write.** Text proposals (`core/proposal.ts`: `replace` by quote, `create`), decided in the manuscript, and notebook edits gated by a remembered choice (ADR-0052).
- **The renderer's CSP is `script-src 'self'`.** No code can be loaded from a package at run time today.

## Principles

1. **The file on disk is the only truth** (ADR-0013 decision 10). A viewer is a lens on a file. It never keeps a second copy that outlives the tab, and an outside change is seen through the revision.
2. **The researcher owns the structure.** No feature depends on a folder or a file name chosen by the app. Associations ("open `.md` under `thesis/` as a manuscript") are the researcher's, kept in the project, and can be changed. Known exception, to revisit: notes live in `notes/` (ADR-0030).
3. **A new file type is added, never wired in.** A type is two registered parts, a server format and an app viewer. Adding one touches no shell, no route and no other type.
4. **One mechanism per concern, shared by every type:** one read, one write with revision check, one change feed, one byte stream, one proposal path, one locator grammar, one save and conflict UI.
5. **Untouched content is never rewritten.** A mode that parses and re-serialises (table, WYSIWYG) must give back the same bytes when nothing was edited, and change only the edited parts when something was. Otherwise every save becomes a diff the researcher did not make.

## Decision

### 1. Two halves per type, joined by a format id

| Half | Lives in | Owns |
|---|---|---|
| **Format, pure part** | `packages/formats` (no Node I/O; imported by server and renderer) | the id, extensions, sniffing, parse and serialise, edits that keep untouched bytes, validation, locators |
| **Format, server part** | `workbench-server/src/formats/<id>.ts` | size limits, derived facts (outline, column summaries, cell count, page count), the operations that need the server (build, run, embeds) |
| **Viewer** | app, `renderer/viewers/<id>/` | modes, editing, what it adds to the shell (§4), how it shows proposals and selections |

Format ids for the MVP: `text`, `markdown`, `latex`, `csv`, `ipynb`, `canvas`, `image`, `pdf`, `media`, `binary`. Proposed later: `mesh` (§10). A viewer declares the formats it opens. More than one viewer may open a format; the CSV text mode and "Open as text" are the text viewer opening a `csv`.

### 2. One generic document service

- **`files.read(path)`** returns `{ path, format, candidates, mediaType, bytes, revision, facts }`, plus the content when the format's loading is `text` or `json` and under its size limit. `facts` is format-specific and typed per format, for example the CSV summary or the LaTeX outline. `candidates` lists the other formats that can open the file.
- **`files.write(path, content, baseRevision)`** is the only write. It runs the format's validator (nbformat, JSON Canvas, UTF-8) before writing. It answers `conflict` with the current revision, writes to a temp file and renames, and emits `files.changed` with the new revision. One `revisionOf` lives here.
- **`files.create`**, **`files.rename`**, **`files.delete`** belong to the same service and are needed for the tree (new file, rename, move). They use the same confinement as today (`workspacePath`).
- **`files.stream(path)`** gives bytes by range, for everything that does not fit in a message: PDF, images, audio, video, meshes. Electron serves it through a privileged app scheme with range support. The browser build serves it through the HTTP transport with its token. It replaces base64 data URLs and generalises `reader.read`.
- **Type operations stay in their namespace and are keyed by path:** `notebook.run|cancel|restart`, `manuscript.build`, and the embeds and links that `map.read` derives today (they become the `canvas` format's facts). `manuscript.read|save`, `map.read|save` and `notebook.read|save` become `files.read|write` (see *Migration*).

### 3. Choosing the viewer

1. The server picks the format: an association of the project (§3.3), then the extension, then content sniffing. A NUL byte in the first 8 KB, or invalid UTF-8, means `binary`; anything else is `text`.
2. The app picks the viewer that opens that format with the highest priority. *Open as…* lists every viewer that opens one of the `candidates`.
3. **Associations are project data** in `project.yaml` ([ADR-0025](0025-project-descriptor.md)), a new optional key read in order, first match wins:

   ```yaml
   viewers:
     - glob: "thesis/**/*.md"
       viewer: manuscript
     - glob: "**/*.dat"
       viewer: csv
   ```

   It is written by *Open as… → Always open files like this with…* (`project.viewers.set`) and can be edited by hand. Unknown keys are kept, as ADR-0025 decision 2 already requires. The defaults (`.tex` to the manuscript viewer, `.md` to the Markdown viewer) live in code and are never written into the file. The main manuscript is the researcher's `locations.manuscript` (ADR-0025 decision 3): it is the file `manuscript.build` builds, and it always opens in the manuscript viewer. A glob that does not parse is reported in the tree's status and skipped, never thrown.
4. **`binary` that is not image or media** opens in the system application (Electron `shell.openPath`). In the browser build the action is drawn unavailable, with its reason (`ui/Unavailable.tsx`).

### 4. The viewer contract and the document host

The Files view becomes the **document host**. It owns the tree, the tabs, the dirty mark, save (Ctrl+S), the conflict card, *Open as…*, and the regions a viewer can fill. A viewer owns only its body.

```ts
interface ViewerDefinition {
  id: string;                         // "csv", "markdown", "manuscript", "notebook", …
  formats: readonly FormatId[];
  priority: number;
  modes: readonly { id: string; label: string }[];   // the first is the default
  load: () => Promise<{ default: ComponentType<ViewerProps> }>;   // React.lazy
}

interface ViewerProps {
  document: DocumentHandle;           // the shared buffer of the tab, see §5
  mode: string;
  host: HostApi;                      // what the viewer may ask of the host
}

interface HostApi {
  contribute(c: Contributions): Dispose;   // side panel sections, dock tabs, toolbar actions, status items, context menu items
  publishSelection(s: Locator | null): void;   // what the agent and notes see as "this"
  request<M extends MethodName>(m: M, p: Params<M>): Promise<Result<M>>;   // the bridge, already confined
  openPath(path: string, at?: Locator): void;
}
```

- **Contributions** are declared slots drawn by the host from the mockup: a side-panel section (CSV chart settings, LaTeX outline), dock tabs (Build, Proposals, Comments), toolbar actions, status-bar items, context-menu items. A viewer never draws chrome outside its body.
- **The contract is serialisable on purpose.** `HostApi` takes and returns data only, so a third-party viewer can later run in a sandboxed frame behind the same contract, carried over `postMessage` (§9), without rewriting the built-in ones.

### 4a. Workspaces, and file actions that hand a file to them

Some formats are edited in a **workspace** of their own, not in Files. The first case is the owner's (2026-11-03): "cuando se clickea un archivo en el arbol de archivos y este es un notebook, entonces se podria visualizar en vista solo lectura el notebook renderizado, y tener algun boton de accion de abrir en notebooks, para que entonces se abre el mismo archivo en el espacio de trabajo de los notebooks y ahi es el lugar donde estos son editados".

- **A workspace is a view of the app with its own tools around a format**, for example kernel, runs and environment for notebooks (ADR-0048, ADR-0050, ADR-0053). It stays a route of its own and is not folded into Files.
- **Files shows such a file through a read-only viewer** that renders it the way the workspace does. That viewer reuses the workspace's own components in a read-only mode, never a copy (one component per piece of UI). For `ipynb` these are cells, Markdown and outputs as `views/notebook` draws them, with no run, no edit and no kernel.
- **A file action registry**, apart from the viewer registry: `{ id, label, icon, formats, when(file, facts), run(host, file) }`.
  - The host draws the actions that apply in the viewer's toolbar and in the context menu of the tree and the tab, whatever viewer has the file open.
  - A workspace contributes its own actions. The text viewer never knows notebooks exist.
- **First action: *Open in Notebooks*** for `ipynb`, contributed by the notebook workspace. It opens the same path in the Notebook workspace (a deep link with the path, as the Reader does with `#/reader?...`), where it is edited. Both views read the same file and revision, so an edit in Notebooks reaches the Files preview through `files.changed`.
- **Later actions follow the same shape:** *Build* for the main LaTeX file, *Ask the agent about this file*, *Open in JupyterLab* (ADR-0013 decision 10), and *Open in system application* (§3.4). That last one becomes an action, not a viewer feature.
- **Whether a format is edited in Files or in a workspace is decided per format by the owner.** Today:
  - CSV, text, Markdown and the manuscript are edited in Files (the Manuscript route is retired, S8 of the plan).
  - Notebooks are edited in their workspace.
  - Mind maps (`canvas`) are edited in their workspace, *Maps and notes* (`map.html`, `#/map`). The owner, 2026-11-03: "los mapas mentales tienen su espacio de trabajo, si se abre desde el visor de archivos entonces tiene el mismo comportamiento que los notebooks, se abre en solo lectura renderizado en Files, y con una accion de abrirlo en su espacio de trabajo si se quiere modificar". Files renders the canvas read-only with the map view's own components and offers *Open in Maps*.
- **The rule behind the two answers:** a format is edited in Files when editing it is the viewer itself (text, CSV, Markdown, manuscript). It is edited in a workspace when it brings tools or a context of its own: kernel and environment for notebooks; linked notes, sources and claims for maps.

### 4b. Only the person changes workspace

The owner, 2026-11-03: "lo que no se puede es que se salte de un espacio de trabajo para otro, eso lo debe controlar el usuario. porque un click erroneo puede cambiar el espacio de trabajo perdiendo todo el hilo de pensamiento". Then: "no me gusta mucho abrir pestañas en segundo plano. podria salir un dialogo diciendo, abrir en... con un check de recordar siempre, y las opciones que estamos manejando. dejarle la libertad al usuario de decidir, y por supuesto esto llevaria un setting en la configuracion para poderlo resetear".

1. **Nothing changes workspace by itself.**
   - A click in the tree only selects and previews.
   - The agent never changes workspace.
   - A link that points into another workspace (a citation, a notebook cell, a claim, a map card) never changes it without step 2.
   - Changing through the activity bar is already the person's act and asks nothing.
2. **Every move into another workspace asks first**, with a dialog:
   - Title *Open in Notebooks* (or *Open in Maps*, and so on).
   - One line saying that this leaves the current workspace and that it stays as it is.
   - **Cancel** and **Open in Notebooks**.
   - A checkbox **Remember my choice**. It remembers only the affirmative answer, per destination workspace: remembering *Cancel* would make the action dead, so with *Cancel* the box is ignored.
3. **No background tabs.** The owner rejected opening a file in another workspace behind the person's back.
4. **A remembered choice is personal and can be reset in Settings.**
   - It lives in the app's configuration folder (`appConfigHome`), never in the project and never in `project.yaml`.
   - A Settings section lists each remembered destination with *Forget*, plus *Forget all*. It follows the pattern of ADR-0052 decision 4 (`views/settings/NotebookPermissions.tsx`). Where it sits in Settings is for the mockup.
5. **Each workspace keeps its state when left:** open tabs, scroll, selection, the side panel and the dock's conversation. Coming back finds it as it was, so even a wanted change loses no thread.
6. **One entry point.** Every cross-workspace move goes through one function, `openInWorkspace(target, path, at?)`, which shows the dialog or applies the remembered choice. A test fails if any other code sets a route of another workspace.

### 5. One buffer per tab, shared by every mode

- A tab holds a **`DocumentHandle`**: path, format, base revision, the content, dirty, and a change stream. Modes and viewers edit the handle, not a private copy. Switching from Table to Text, or from WYSIWYG to Code, therefore keeps unsaved edits, and save is the host's single path.
- **The canonical content of a text format is its text.** A structured mode keeps a parse of it and writes back by edits on the text: changed cells or blocks only (principle 5). The CSV table changes the bytes of the edited cell and re-quotes only that cell. The Markdown WYSIWYG must pass a round-trip test on the project's own notes before it is adopted.
- **`ipynb` and `canvas` are JSON formats:** their canonical content is the validated object, and their text mode is the JSON in Monaco.

### 6. Text editing: one Monaco wrapper and a language registry

- **`ui/TextEditor.tsx` is the only wrapper of Monaco.** It is used by the text viewer, by the code modes of CSV and Markdown, by the manuscript, and later by notebook cells if the owner decides so (open). Monaco is loaded lazily. Its workers are bundled by Vite and allowed by the CSP (`worker-src 'self'`).
- **Language features are registered apart from viewers**, in `renderer/languages/<id>.ts`: tokenizer, completion, hover, diagnostics, code actions. This is the integration point the owner chose Monaco for. The first providers that connect the system are:
  - `\cite{` and `[@` completion from the project's libraries,
  - wikilinks and note completion,
  - references to ledger claims,
  - diagnostics from the server (LaTeX build, later texlab or LTeX+).
- **LaTeX needs a Monarch tokenizer** written for this, because the CodeMirror `stex` mode does not carry over. `latex-outline.ts` is independent of the editor and stays.

### 7. Agent and notes: one locator grammar, one proposal path

- **Every viewer publishes its selection as an ADR-0006 locator:**
  - text: `TextQuoteSelector` with `TextPositionSelector`,
  - CSV: a `FragmentSelector` conforming to RFC 7111 (`row=`, `col=`, `cell=`),
  - PDF: as in ADR-0056,
  - image: a media-fragment `xywh=` rectangle,
  - notebook: cell id with a text selector.

  The same locator serves the dock agent's "this", an anchored note (ADR-0013 decision 8) and evidence for a claim. A new viewer is integrated with the agent, notes and ledger the moment it publishes locators.
- **Agent writes to any project file are proposals** (ADR-0013 decision 4). `ProposalChange` grows by format, for example a `csv` cell change, while `replace` and `create` stay as they are. Each viewer draws the proposals for its file: a diff in Monaco, highlighted cells in the table, cell badges in the notebook. Deciding remains `manuscript.decide`, renamed `proposals.decide` because it is no longer manuscript-only.
- **Two systems stay for now:** notebook edits under ADR-0052, and text proposals. Unifying them is open. The proposal contract above must not make that unification harder.

### 8. Views are not files until saved

- **Two kinds of state are kept apart:**
  - **View state** is personal and disposable: mode, scroll, column widths, chart being explored. It is kept per project in app state outside the tree, never in the researcher's folders.
  - **Work products** are what the researcher decides to keep. A chart becomes one with *Save chart*: a small spec file (ECharts option plus the CSV path and revision it was drawn from), saved where the researcher chooses. It is a file with its own `chart` format and viewer, so it is reopened, proposed on by the agent and exported like any other.
- **Exports carry their denominator and source** (ADR-0013 decision 9). A kept figure becomes an Artifact when produced by a Run (D8).

### 9. Built-in viewers first, plugin viewers by manifest later

- The MVP viewers are built into the app bundle and registered in `renderer/viewers/index.ts`, one line each.
- **Domain viewers are packages with a manifest** (ADR-0013 decision 11): formats, extensions and a viewer entry. Because the CSP forbids loading package code into the app origin, a plugin viewer runs in a **sandboxed frame on its own origin**, speaking the §4 contract over `postMessage`. It receives bytes through `files.stream` and never reaches the bridge directly. A plugin can also bring a server format, running where Pi packages already run (`package-port.ts`).
- The security review of plugin viewers belongs to the ADR that builds them, not to this one.

### 10. Proposed, not decided: the 3D scientific viewer

`.vtk`, `.vtu`, `.stl` and similar need a `mesh` viewer. It is the natural first plugin viewer. It needs its own study:

- readers (vtk.js for VTK legacy and XML; STL is simple),
- field colouring and cut planes,
- large meshes (memory, level of detail, streaming through `files.stream`),
- WebGL in the Electron renderer,
- opening notebook outputs in the same viewer.

Until then these files follow §3.4.

### 11. MVP viewers

| Viewer | Formats | Modes | Edits | Contributes |
|---|---|---|---|---|
| text | `text`, and any other as *Open as text* | Code | yes (Monaco) | language features |
| csv | `csv` | Table, Text, Chart | cells, rows, columns; text | chart settings (side panel), column summaries |
| markdown | `markdown` | WYSIWYG, Code, Split | yes | formatting toolbar |
| manuscript | `latex`, and `markdown` by association | Code (later Visual) | yes | outline, Build, Proposals, Comments |
| image | `image` | Picture | no (SVG: *Open as text*) | — |
| pdf | `pdf` | the Reader (ADR-0056) | no (notes) | the Reader's panels |
| media | `media` | Player | no | — |
| notebook-preview | `ipynb` | Rendered (read-only) | no; *Open in Notebooks* (§4a) | the action |
| map-preview | `canvas` | Rendered (read-only; pan and zoom allowed) | no; *Open in Maps* (§4a) | the action |
| binary | `binary` | Facts | no | *Open in system application* |

## Protocol

Shapes in the notation of `methods.ts`. `revision` is `sha256:<hex>` of the bytes, computed in one place.

```ts
"files.read": {
  params: { path, maxBytes? },
  result: {
    path, format: FormatId, candidates: FormatId[], viewer?: string,   // viewer: from an association
    mediaType, bytes, revision,
    facts: FactsOf<format>,               // csv: summary, rows, columns; latex: outline; ipynb: cells; pdf: pages …
    content?: { text: string } | { json: unknown },   // absent for streamed formats or above the limit
    limit?: { editable: false, reason: string },      // e.g. above the edit limit: read-only with its reason
  },
}
"files.write":  { params: { path, baseRevision, text } | { path, baseRevision, json }, result: { revision } }
"files.create": { params: { path, text?, json? }, result: { revision } }   // refuses an existing path
"files.rename": { params: { from, to }, result: {} }                     // refuses an existing target
"files.delete": { params: { path, revision }, result: {} }               // a file at that revision; an empty directory
"project.viewers.set": { params: { glob, viewer } | { glob, remove: true }, result: {} }
// event
"files.changed": { paths: string[], revisions?: Record<string, string> }
```

- **Errors:** they keep the codes of `errors.ts`.
  - `not_found`;
  - `conflict` with `data.revision`;
  - `invalid_params` for a validator's first problem, as `map.save` and `notebook.save` do today;
  - `rejected` for the cases below.

  `rejected` covers a path outside the project or inside `.git`, a write above the format's limit, a binary format written as text, and an existing target. A message never echoes file content.
- **Limits** live in the format's server part. Text keeps today's 512 KB read default and 16 MB maximum; the edit limit (about 2 MB) is the renderer's, reported in `limit`. Streamed formats have no message limit.
- **Stream:** `kq-file://project/<path>` in Electron, `GET /files/<path>` with the session token in the browser build. Both honour `Range`, answer `416` on a bad range, set the format's MIME type and `X-Content-Type-Options: nosniff`, and never follow a symlink.

## Security

- **Every path is confined by `workspacePath`** (lexical containment, no symlink on the path), as `files.ts` does today. `files.write`, `files.rename` and `files.delete` additionally refuse `.git/**`. Ledger journal paths are refused here; the ledger has its own tools.
- **A viewer never runs file content as code.** SVG is shown only through `<img>` (today's rule). Markdown is rendered without raw HTML. Notebook `text/html` stays text (ADR-0013 decision 10).
- **Content-Security-Policy changes**, the only ones allowed:
  - `worker-src 'self'` for Monaco;
  - `kq-file:` added to `img-src`, `media-src` and `connect-src`.

  `script-src` stays `'self'`.
- **Plugin viewers** (§9) get their own origin and no bridge. Their review is the plugin ADR's.
- **The agent writes only through proposals** (§7). `files.write` is a person's act from the host, never an agent tool.

## Migration (each step keeps every test and aria baseline green)

The plan's units, in brackets, carry these steps out with their dependencies and evidence.

1. **Registry, no visible change** [R1, R2]. Extract `ViewerDefinition`, the host and the `switch` cases of `FileViewer.tsx` into `viewers/*`. Parity and aria baselines unchanged.
2. **Server document service** [S1–S5]. Add `packages/formats`, `files.write|create|rename|delete|stream` and `formats/`. Move `revisionOf` and the atomic write into it, then make `manuscript.save`, `map.save` and `notebook.save` thin aliases of `files.write` with no change in behaviour.
3. **`DocumentHandle`, dirty, save and conflict in the host** [R3], reusing `ConflictCard`.
4. **Monaco `TextEditor` and the text viewer** in Files [U1] (mockup needed).
5. **Manuscript as a viewer** with its contributions [U2, U8] (mockup needed). Then retire the Manuscript route, its rail entry and its baselines (owner's request).
6. **CSV editing and Chart, Markdown WYSIWYG, media and binary** [U3–U6, U9, A1, A2] (mockups needed). Each is an independent viewer.
7. **Notebook preview and *Open in Notebooks*** [A3, U7]. The file action registry, then the read-only notebook viewer in Files over the notebook view's own components. The Notebook workspace stays, and reads and writes through the document service. The same for mind maps: a read-only canvas in Files and *Open in Maps* [U10].

## Rejected

- **One component that branches on type** (today's `switch`): every new type edits the centre, and modes cannot share a buffer.
- **A view per type with its own `read`/`save`** (today's manuscript, map and notebook): it repeats revision, write, conflict and watch for every type, and a file can live in only one view.
- **Folder conventions to recognise a manuscript**: they contradict principle 2.
- **Loading plugin code into the app origin**: it breaks the CSP and gives a package the whole bridge.

## Consequences

- **Positive:**
  - A new type is one format file, one viewer folder and one registry line.
  - The agent, notes and ledger reach every type through locators and proposals.
  - One save path means one conflict behaviour.
- **Negative:**
  - The Files shell becomes the most central code of the app and needs the strongest tests: contract tests over the registry (unique ids, a default mode, every format has a viewer), and round-trip tests per structured mode.
  - Monaco adds several MB and a LaTeX tokenizer to write.
  - `files.write`, `files.stream` and `files.delete` are new surface that writes and serves the researcher's files, and must keep `workspacePath` confinement and be tested against symlinks and `..`.
  - The Manuscript view changes place, and Files gains notebook previews. Both need mockups and baseline updates.
  - The notebook components must accept a read-only mode, which touches `views/notebook`.

## Open

- Whether Monaco replaces CodeMirror in notebook cells.
- Where viewer contributions to the side panel are drawn, given that `files.html` puts the tree there (a second section, a panel that replaces the tree, or the dock). This is for the mockups; it is not decided here.
- The Markdown WYSIWYG library (candidates: Milkdown, TipTap, MDXEditor). It is chosen by a round-trip test on real notes, and by a licence and version check in the registry.
- Unifying notebook edits (ADR-0052) with text proposals.
- Whether the note index follows `locations.notes` of `project.yaml` (ADR-0025) instead of a fixed `notes/` (principle 2 against ADR-0030).

## Mockups needed from the owner

- `files.html` states:
  - Text in Monaco, with modified, save and conflict.
  - CSV with cell editing.
  - CSV with the Table/Text/Chart switch and the chart side panel.
  - Markdown in WYSIWYG and Split.
  - Image, PDF, media and binary inside Files.
  - *Open as…*.
  - A notebook rendered read-only, with *Open in Notebooks*.
  - A mind map rendered read-only, with *Open in Maps*.
  - The *Open in …* dialog with *Remember my choice* (§4b).
- The Settings section for remembered workspace choices, with *Forget* and *Forget all*.
- The manuscript as a viewer inside Files.
