# ADR-0060 — The project file is the unit of work: one document host, formats on the server, viewers in the app

**Date:** 2026-11-03
**Status:** Accepted by the maintainer, 2026-11-25. Proposed on 2026-11-03 (the maintainer's requests of 2026-11-03: the Files view is read-only and must be editable; Monaco replaces CodeMirror for text; each type has its own viewer; unknown non-binary files are text; other binaries open in the system application; the CSV viewer can draw a chart; Markdown has a WYSIWYG mode; the Manuscript view folds into Files; the researcher, not the app, decides the folder structure)
**Implementation:** S1, S2, S3, S4 and S5 of the plan are built (2026-11-25), server side and the Electron main process; the renderer is untouched apart from the Content-Security-Policy. The Accepted status is the maintainer's of 2026-11-25. The rest (R*, U*, A*) is not started, and the editing UIs still wait for the maintainer's mockups.
**Implementation (2026-12-30):** this replaces the line above: the server, the document host, the viewers and the editors are built, with the viewers of tables, media, meshes, HDF5, FITS and molecules. The sections below tell each one, and *Migration* is history.
**Implementation (2026-12-24):** *Open in…* of a table makes a notebook or a script that reads it, and the question before leaving Files can be remembered for each place and forgotten in Settings › Permissions (`files.openWithoutAsking`).
- **`packages/formats`** (`@kinquiria/formats`, no Node I/O): `FormatId`, the extension table, `sniff`, `formatOf`, `candidatesOf`, `mediaTypeOf`, `validateContent`, the CSV document (`parseCsvDocument`, `serializeCsvDocument`, `applyCellEdits`), the summaries, and the LaTeX outline. The notebook and canvas validators stay in the server and are passed to `validateContent`, because this package cannot import the server.
- **`files.read2` is a new method name**, not a `version` parameter. `files.read` keeps its `kind`-tagged result and is unchanged, so no renderer code changes until R2 moves `useFile` and then deletes `files.read` (the name `files.read2` goes with it, or is kept as the only one, the maintainer's call at R2). Its result is told apart by `format`, each with typed `facts`: `latex {outline, title?}`, `csv {delimiter, columns, totalRows, summary}`, `ipynb {cells, language?, problem?}`, `canvas {nodes, edges, problem?}`, `pdf {byteHash}`. `content` is `{text}`, or `{json}` for a valid notebook or canvas; an invalid one keeps its text and says why in `facts.problem`. `maxBytes` defaults to 2 MB (the edit size) and a larger file has no `content` and a `limit` with its reason in words; a CSV up to 16 MB still has its facts.
- **`workbench-server/src/documents.ts`** holds the one `revisionOf`, the one atomic write (`commit`: size, then revision, then temporary file and rename, then announce) and the one creation (`writeNew`: written whole, then linked in). `files.write|create|rename|delete` are in it. `files.delete` takes `revision` as optional: it is required for a file and not used for an empty directory. A refusal never echoes file content or a path outside the project.
- **Confinement of the mutating methods** is stricter than the reads: besides `workspacePath`, the path must stay inside the project (the harness also admits the library roots), outside `.git`, and outside `ledger/journal`. The project folder itself cannot be renamed or deleted.
- **`files.changed` carries `revisions`** for what the document service changed (`absent` for a path that is gone, the form the notebook watcher already used). It is emitted from the one callback in `server.ts`, which also emits `manuscript.changed`, `map.changed` or `notebook.changed` by extension. The three services still emit their typed event for a change seen only by the watcher.
- **The three aliases** (`manuscript.save`, `map.save`, `notebook.save`) keep their validation and their own refusals and then call `documents.commit`, which is also the end of `files.write`. They are not routed through `files.write` itself, because that would change their errors (`not a .tex file`, `params.canvas: …`). Their server tests pass unchanged.

S3 (byte stream), 2026-11-25:

- **There is no `files.stream` RPC method.** The stream is the two doors the *Stream* paragraph names, over one reader, `workbench-server/src/stream.ts` (`createFileStreamer`, `parseRange`, `readRange`). `reader.read` now reads with the same `readRange`; its contract is unchanged and its tests pass untouched.
- **Answers:** `400` for a bad path (empty, NUL, absolute, a `..` segment), `403` for a path outside the project, a symlink at any level (also refused by `O_NOFOLLOW` at the open) or anything inside `.git` (the stream refuses `.git` like the writes do, although `files.read2` does not), `404` for a missing file, a folder or a path through a file, `405` for any method but GET and HEAD, `206` with `Content-Range` for one range, `416` with `Content-Range: bytes */<size>` for a malformed range, several ranges, a start past the end or any range of an empty file. A range in a unit other than bytes is ignored, as the RFC says. An end past the file is clamped. Error bodies are a short fixed text, never the path.
- **Headers on every answer:** `Content-Type` from `mediaTypeOf` (`application/octet-stream` when unknown), `Content-Length`, `Accept-Ranges: bytes`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store` and `Content-Security-Policy: default-src 'none'; sandbox`, so a file opened by its own address (an SVG with a script) runs nothing.
- **Electron:** main registers `kq-file` as a privileged scheme (`standard`, `secure`, `supportFetchAPI`, `stream`, `corsEnabled`; not `bypassCSP`) before the app is ready, and `protocol.handle("kq-file")` serves `kq-file://project/<path>` of the open project through the streamer (imported lazily from `@kinquiria/workbench-server`; the package's `./utility-entry`-style subpath for it is a follow-up). The path is taken from the raw URL. The window is a `file:` page, so main adds `Access-Control-Allow-Origin: *` to this scheme's answers only.
- **Browser build:** `GET /files/<path>` (and `HEAD`) on the existing server, with the session token in the `token` query (an `<img>` or `<video>` cannot set headers, as for `/events`) or as a Bearer header. It is on only when `projectDir` is given to `serveHttp` (`http-entry.ts` gives it). The path is read from the raw request line, so an encoded `%2e%2e` reaches the streamer as `..` and is refused with `400` rather than folded away by URL parsing.
- **The Content-Security-Policy of `renderer/index.html` is now:**

  `default-src 'self'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: kq-file:; media-src 'self' kq-file:; font-src 'self'; connect-src 'self' kq-file:; object-src 'none'; base-uri 'none'; form-action 'none'`

  Only `worker-src 'self'`, and `kq-file:` in `img-src`, `media-src` and `connect-src`, were added by S3; `'unsafe-inline'` in `style-src` was added by U1 (below). In the browser build the same origin serves `/files/`, so `'self'` already covers it. `tests/ui/src/app.spec.ts` still passes its CSP assertions by reading (`default-src 'self'`, `connect-src 'self'`, no unsafe-*); not run here.

### U1, what a text above the edit limit cannot say

U1 (Monaco), 2026-11-25, text viewer:

- **A text above the edit limit (2 MB) is read-only and the server does not read it whole**, so the host cannot count its lines or tell its line ending. `files-text.html` `#too-large` draws "41 872 lines" under the title and an "LF" item in the status bar; the app draws neither for such a file (the title keeps its size and "UTF-8", the status bar keeps "Read-only", the encoding and the language). It says nothing rather than guess a line ending: a CRLF log would show "LF". The parity gate lists the missing status item against this paragraph.

U1 (Monaco), 2026-11-25, CSP:

- **`style-src` is now `'self' 'unsafe-inline'`; nothing else changed.** *Why:* Monaco 0.58 writes `<style>` elements (its theme, token colours and widget rules) and sets `style` attributes through `setAttribute`. Measured in the built app under `style-src 'self'`: 2 `style-src-elem` and about 15 `style-src-attr` violations, each a console error, with the theme, the token colours and the current line not applied. *What stays strict:* `script-src 'self'`, `worker-src 'self'`, `connect-src 'self' kq-file:`, `default-src 'self'`, `object-src 'none'`. *Risk:* CSS injection only, no script execution; the app renders no remote or untrusted HTML (file text goes to the editor as text, Markdown is rendered by the sanitising pipeline). *Reversible:* drop the keyword and the editor loses its theme (an editor with a strict policy would need a library that styles through CSSOM only). Decided on 2026-11-25, under the maintainer's standing instruction to proceed without asking. `tests/ui/src/app.spec.ts` now asserts each directive: `script-src 'self'`, `worker-src 'self'`, and that `'unsafe-inline'` appears in `style-src` only.

### U2 and U8: the manuscript as a viewer, and the retired activity-bar entry

U2 and U8, 2026-11-25:

- **Activity-bar Manuscripts entry retired by the maintainer, 2026-11-03; the mockups still draw it until the maintainer edits them.** `files-manuscript.html`'s rail lists "Manuscripts" because it copied the rail of `files.html`; the maintainer's decision ("podemos eliminar la pestaña de manuscrito") wins. The app has no such entry, and the parity gate lists the missing link against this paragraph. `#/manuscript` still resolves: it hands `locations.manuscript` (else the first `.tex`) to Files, which opens it in the manuscript viewer.
- **`HostApi.contribute(LiveContributions)`** is added as §4 names it. Deviation: a built-in viewer contributes React nodes for the content of a slot (side-panel sections, head toolbar, dock tabs, status items); a plugin viewer behind a frame (§9) will contribute data through the same slots. `manuscript.list` gains an optional `main`.
- **Citation completion** reads `library.sources` (filtered by what is typed); the server states no citation key, so the key shown is derived (`surname + year`).
- **What `files-manuscript.html` draws that the app does not (listed in the parity allowlist against this heading):**
  - the activity-bar *Manuscripts* link (above);
  - the second and third tabs `sections/results.tex` and `refs.bib`: the host names a tab by the file's base name, with a close mark on every tab that is not dirty (`files.html`, `files-text.html`), and the viewer head shows the path in full (`manuscript/main.tex`, the fixture's folder);
  - *Save* is drawn enabled for a clean file (`files-text.html`); the mockup draws it unavailable ("Nothing to save");
  - *Editing* / *Suggesting*: Suggesting is not available, so Editing is the one pressed;
  - the comment markers in the gutter, *Make review comment*, the human tracked-change card in Proposals (its Accept and Reject) and the Comments cards (Reply, Resolve, Re-anchor…): comments and tracked changes have no server method;
  - the rendered PDF page's headings: this build ships no TeX toolchain;
  - the status item "build ✓ 2.1 s": the build state is "no build yet" with a hammer icon until a build runs.
- **Unavailable, drawn honestly:** Visual mode, Suggesting, comment and note on a selection, Discuss, the Evidence row, "Synced to line" (no TeX toolchain), grammar, and the Comments tab (no review method).

S5 (associations), 2026-11-25:

- **Pure part** in `packages/formats/src/associations.ts`: `compileGlob`, `chooseViewer`, `DEFAULT_VIEWERS` (every format has one), `viewerFormat`. Glob syntax: `*` (not `/`), `**`, `?`, `{a,b}` (not nested); a glob with no `/` matches the file name at any depth, one with a `/` the project-relative path. Broken: empty, NUL, absolute, a `..` segment, an unclosed or nested brace. Precedence: association, then the manuscript location, then the extension, then the sniff. An association to a viewer that opens text, on bytes that sniff as binary, is skipped with a problem. An association to a viewer id the code does not know (a plugin's) is kept and the format stays that of the extension.
- **`files.read2`** reports `viewer`, `viewerFrom` (`association`, `location` or `default`) and, when there is something to say, `problems` (a broken glob, a malformed entry, a `project.yaml` that does not parse, a skipped association). A read never fails because of the file's associations.
- **`locations.manuscript`**: when its `path` is a project-relative file path (not `..`, not absolute), that file opens in the manuscript viewer as `latex`, whatever its extension, unless an association says otherwise. `manuscript.build` now takes an optional `path` and, without one, builds that file (`invalid_params` when there is none).
- **`project.viewers.set`** (`{glob, viewer}` or `{glob, remove: true}`) in `workbench-server/src/viewers.ts`. A new glob goes at the front of the list (the newest choice wins); the same glob changes its viewer in place; removing the last one removes the key. The server has no YAML dependency, so it reads through the harness's `readProject` and writes by replacing only the text of the `viewers` key (its line and the indented or `-` lines after it), or appending it; the rest of the file is byte for byte as it was, line endings included. The candidate is parsed in a scratch folder first and must equal the old document everywhere but `viewers`, else nothing is written. The block is written in one canonical form (JSON-quoted scalars); comments inside the old `viewers` block are not kept; extra keys of an entry are. It writes through `documents.commit`, so it is serial, atomic and announces `files.changed` for `project.yaml`. A `project.yaml` that is a symlink, does not parse or is absent is refused and left alone.

**Refines:** [ADR-0013](0013-desktop-workbench.md) decision 11 (viewers are plugins by media type) and decision 15 (ECharts for charts, three.js only in viewer plugins). **Supersedes, when step 5 lands:** ADR-0013 decision 5 in its choice of CodeMirror 6.
**Related:** [ADR-0006](0006-structural-locators.md) (locators); [ADR-0013](0013-desktop-workbench.md) decisions 4 (agent writes are proposals), 8 (anchored notes), 9 (charts carry their denominator), 10 (the file on disk is the only truth); [ADR-0030](0030-one-notes-space-tagged-by-vocabulary-and-free-tags.md); [ADR-0052](0052-agent-notebook-changes-ask-with-a-remembered-choice.md); [ADR-0056](0056-pdf-reader-and-annotations.md).

### U3. Editing a CSV or TSV

U3 (CSV editing), 2026-11-25, built from `files-csv-edit.html` (drawn from `files.html` and `files-text.html`; the maintainer has not reviewed it yet):

- **A CSV or TSV opens as an editable table with a Table / Text mode switch in the head.** Table edits a cell (double click, Enter or F2; Esc cancels, Enter and Tab commit), adds or deletes a row or a column from the edit bar, and Text is the shared buffer in Monaco. Both write the same buffer, so the host's single Save, the tab's dot and the conflict card are the ones of every text file. A cell edit rewrites only that cell's bytes and quotes only that cell (`applyCellEdits`); adding or deleting a row or a column (`insertRow`, `deleteRow`, `insertColumn`, `deleteColumn` in `@kinquiria/formats`) writes only the line or the cells it adds or removes.
- **`files.html` shows the same file without the edit controls, so on that page the app draws extra: the Table and Text buttons and Save** (placed at the end of the tab bar, see below). `files.html` stays the mockup of the read view; `files-csv-sheet.html` is the mockup of the same file once it can be edited.
- **The summary above the table is computed from the buffer, so it follows every edit**; it is the same `summarizeColumns` the server uses. The spread row stays the honest "not yet available" line.
- **A column name is edited in the table's head** (double click, or F2 on the focused head): U3-1 is closed by `files-csv-sheet.html` (below). A new column is named `new_column` (`new_column_2` and so on when taken) and is renamed there.
- **Above the 2 MB edit limit the table is read-only, as before: no mode switch, and Save is drawn unavailable with the reason**, as for a text above the limit (U1). The menus there offer only what reads, because filter, sort, find, hidden columns and frozen columns are views and still work. The mockup draws no state for it.
- **`@kinquiria/workbench-app` now depends on `@kinquiria/formats`** (workspace dependency, no new package): the renderer parses and edits the buffer itself rather than asking the server per keystroke.

#### CSV table: Jspreadsheet CE (maintainer decision 2026-11-25)

> Replaced by [ADR-0072](0072-the-csv-viewer-is-our-own-grid-and-draws-charts.md): the table is our own grid since 2026-12-23, and the library is gone. What this section says of the file's text (every edit is an operation on it) still holds.

**The table editor is Jspreadsheet CE** (`jspreadsheet-ce` 5.0.4 and `jsuites` 6.6.1, MIT, both pinned), not a grid of our own. The maintainer accepted that its grid does not look exactly like the mockup, because it gives the spreadsheet behaviour (selection, editor, clipboard, fill handle, resize, filters, context menu, events) that was being rebuilt by hand, and its events can drive the charts of U4 later. SheetJS CE is not used. The React wrapper `@jspreadsheet-ce/react` is not used either: the library is driven from one component (`viewers/csv/CsvTable.tsx`), which adds nothing between the wrapper and our model. The earlier custom grid (selection, keys, clipboard, virtualisation, menus, filter dialog) is deleted.

**The file's text stays the truth** (§5, principle 5). The grid is built from the buffer and is never written back as an array. Each thing the grid reports becomes an operation of `@kinquiria/formats` on the text, which rewrites only the bytes it touches, keeps quoting, line endings, blank lines and the BOM, and leaves `007` as `007`:

| The grid reports | The text operation |
|---|---|
| `onafterchanges` (an edit, Delete, the fill handle, replace) | one `applyCellEdits` of all the cells |
| `onbeforepaste` (refused, done by us) | `applyCellEdits`, and `insertRows` for rows past the end |
| `onchangeheader` | `applyCellEdits` on the header row |
| the context-menu items (the grid's own insert and delete are refused by `onbeforeinsert*` and `onbeforedelete*`) | `insertRows`, `deleteRows`, `duplicateRow`, `moveRow`, `insertColumn`, `duplicateColumn`, `moveColumn`, `deleteColumns`, `removeDuplicateRows`, `trimWhitespace`, `changeDelimiter` |
| `onresizecolumn` | the view (widths): nothing is written |
| sort | the view: the grid is rebuilt from the text in the order of the sorts; nothing is written |

A row of the grid is mapped to the file's row through the order of the sorts, so an edit or a delete in a sorted grid changes the right row. After a structural operation the grid is rebuilt from the new text and the selection is put back; after a cell edit it is not.

- **Turned off:** formulas (`parseFormulas: false`; the formula `eval` of the library cannot run, as the page's CSP has no `unsafe-eval`, and the build's warning about it is silenced for this package in `vite.config.ts`), HTML in cells, `autoCasting`, column types (every column is `text`), the toolbar, tabs and worksheets, "About", comments, the grid's own sorting by a click on a head, column and row dragging, and its own insert and delete. No Pro feature is used. No remote font or script is loaded: the library names the Material Icons font but ships none, and what it would draw with it is hidden; the CSS has only same-origin and `data:` images.
- **Undo and redo are the table's own** (Ctrl+Z, Ctrl+Y, captured before the library sees them): a stack of texts with the view, so they agree with the host's Save and dirty mark (a test undoes back to the saved text and sees the mark go). The grid's own history is never used. A change made in Text mode or a reload empties them.
- **Our components around the grid, as in `files.html`:** the viewer head (size, shape, UTF-8, delimiter, line ending on one line, find box, Copy path, Open in notebook; the Table / Text switch and Save at the end of the tab bar), the column summary strip (spread bars, type, missing, min and max, from `describeColumns`, scrolling sideways with the grid), and the foot (`Rows a–b of N · Sorted by … · … · Rendered on demand`). The grid is themed with the tokens (`--border`, `--paper`, `--surface`, `--ink`, `--primary` …) through the library's own CSS variables, so light, dark and the Appearance sizes follow.
- **What the library gives natively:** cell, range, row, column and all selection; the editor (Enter, F2 by typing, Esc); arrows, Tab, Home/End, PageUp/Down, Ctrl+arrows (also the way to the last of 50 000 rows); Ctrl+C/V with TSV from and to Excel and LibreOffice; the fill handle; column resize; the filter row (value lists; it only hides rows); the context menu surface; row numbers (the file's number of each row); freezing columns.
- **What is ours:** the context menu's items (cell, row number, head, corner) in the order of `context-menus.html`; insert, duplicate, move and delete of rows and columns; sort and multi-sort; hide and show columns; rename a head (an input over it, because the grid asks with `prompt`, which the desktop app does not have); find and replace (case, whole cell, regex); Ctrl+D and Ctrl+R; remove duplicate rows, trim whitespace, change delimiter; freeze; undo and redo; the read-only rule (above 2 MB the grid is not editable and its menu offers only Copy; sort, filter and search still work as a view).
- **Large tables:** the grid's lazy loading draws about a hundred rows at a time (tested with 50 000: Ctrl+Down reaches the last row, which is edited and saved). The placeholder rows of `files.html` are not drawn (the grid has none), and the foot's window is computed from the scroll.
- **Differences from `files.html` and from `files-csv-sheet.html`:** the grid body (its own table, a filter row under the heads, no `NA` chip for an empty cell, a different context menu) is listed in `tests/ui/parity-allowlist.json` against this section. The summary strip, the head and the foot are ours and match. `files-csv-sheet.html` (a draft for the custom grid; the maintainer has not reviewed it) stays as the drawing of those, and of the find bar and the menus' content.
- **Open for the maintainer:** the filter row and the grid's look are the library's; the grid's native value-list filter has no counts; whether Enter should move down instead of editing.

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

Some formats are edited in a **workspace** of their own, not in Files. The first case is the maintainer's (2026-11-03): "cuando se clickea un archivo en el arbol de archivos y este es un notebook, entonces se podria visualizar en vista solo lectura el notebook renderizado, y tener algun boton de accion de abrir en notebooks, para que entonces se abre el mismo archivo en el espacio de trabajo de los notebooks y ahi es el lugar donde estos son editados".

- **A workspace is a view of the app with its own tools around a format**, for example kernel, runs and environment for notebooks (ADR-0048, ADR-0050, ADR-0053). It stays a route of its own and is not folded into Files.
- **Files shows such a file through a read-only viewer** that renders it the way the workspace does. That viewer reuses the workspace's own components in a read-only mode, never a copy (one component per piece of UI). For `ipynb` these are cells, Markdown and outputs as `views/notebook` draws them, with no run, no edit and no kernel.
- **A file action registry**, apart from the viewer registry: `{ id, label, icon, formats, when(file, facts), run(host, file) }`.
  - The host draws the actions that apply in the viewer's toolbar and in the context menu of the tree and the tab, whatever viewer has the file open.
  - A workspace contributes its own actions. The text viewer never knows notebooks exist.
- **First action: *Open in Notebooks*** for `ipynb`, contributed by the notebook workspace. It opens the same path in the Notebook workspace (a deep link with the path, as the Reader does with `#/reader?...`), where it is edited. Both views read the same file and revision, so an edit in Notebooks reaches the Files preview through `files.changed`.
- **Later actions follow the same shape:** *Build* for the main LaTeX file, *Ask the agent about this file*, *Open in JupyterLab* (ADR-0013 decision 10), and *Open in system application* (§3.4). That last one becomes an action, not a viewer feature.
- **Whether a format is edited in Files or in a workspace is decided per format by the maintainer.** Today:
  - CSV, text, Markdown and the manuscript are edited in Files (the Manuscript route is retired, S8 of the plan).
  - Notebooks are edited in their workspace.
  - Mind maps (`canvas`) are edited in their workspace, *Maps and notes* (`map.html`, `#/map`). The maintainer, 2026-11-03: "los mapas mentales tienen su espacio de trabajo, si se abre desde el visor de archivos entonces tiene el mismo comportamiento que los notebooks, se abre en solo lectura renderizado en Files, y con una accion de abrirlo en su espacio de trabajo si se quiere modificar". Files renders the canvas read-only with the map view's own components and offers *Open in Maps*.
- **The rule behind the two answers:** a format is edited in Files when editing it is the viewer itself (text, CSV, Markdown, manuscript). It is edited in a workspace when it brings tools or a context of its own: kernel and environment for notebooks; linked notes, sources and claims for maps.

### 4b. Only the person changes workspace

The maintainer, 2026-11-03: "lo que no se puede es que se salte de un espacio de trabajo para otro, eso lo debe controlar el usuario. porque un click erroneo puede cambiar el espacio de trabajo perdiendo todo el hilo de pensamiento". Then: "no me gusta mucho abrir pestañas en segundo plano. podria salir un dialogo diciendo, abrir en... con un check de recordar siempre, y las opciones que estamos manejando. dejarle la libertad al usuario de decidir, y por supuesto esto llevaria un setting en la configuracion para poderlo resetear".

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
3. **No background tabs.** The maintainer rejected opening a file in another workspace behind the person's back.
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

- **`ui/TextEditor.tsx` is the only wrapper of Monaco.** It is used by the text viewer, by the code modes of CSV and Markdown, by the manuscript, and later by notebook cells if the maintainer decides so (open). Monaco is loaded lazily. Its workers are bundled by Vite and allowed by the CSP (`worker-src 'self'`).
- **Language features are registered apart from viewers**, in `renderer/languages/<id>.ts`: tokenizer, completion, hover, diagnostics, code actions. This is the integration point the maintainer chose Monaco for. The first providers that connect the system are:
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
- **Exports carry their denominator and source** (ADR-0013 decision 9). A kept figure becomes an Artifact when produced by a Run (ADR-0016).

### 9. Built-in viewers first, plugin viewers by manifest later

- The MVP viewers are built into the app bundle and registered in `renderer/viewers/index.ts`, one line each.
- **Domain viewers are packages with a manifest** (ADR-0013 decision 11): formats, extensions and a viewer entry. Because the CSP forbids loading package code into the app origin, a plugin viewer runs in a **sandboxed frame on its own origin**, speaking the §4 contract over `postMessage`. It receives bytes through `files.stream` and never reaches the bridge directly. A plugin can also bring a server format, running where Pi packages already run (`package-port.ts`).
- The security review of plugin viewers belongs to the ADR that builds them, not to this one.

### U6. Media, binary files and Open in system application

Built from `files-media.html` (drawn as the maintainer allowed). Audio and video play in the browser's own element, streamed through `kq-file:` (so seeking uses `Range`); the browser build has no stream address on the page yet, so there it shows the facts and an honest "Playing here: not yet available". A binary file shows its size and type. *Open in system application* is main's `shell.openPath`: the path is confined to the open project (realpath, no link out), and a program (`.exe`, `.sh`, `.app`, `.desktop`, `.jar`, ...) is refused, because this opens documents and never runs code. In the browser build the button is drawn disabled with its reason (it needs the desktop app); the mockup draws it enabled, and that is the one listed difference (parity allowlist, screen *files binary*). Video and audio are not in the parity gate for the same reason: the player runs in the desktop app only.

### Q1 decided: Monaco in notebook cells (maintainer, 2026-11-25)

The maintainer asked for one text editor, with one set of styles, everywhere. Notebook code cells move from CodeMirror 6 to the shared `ui/TextEditor.tsx` (Monaco), so the colour scheme, font and size of Settings > Appearance (ADR-0065) apply to cells exactly as to Files. The cell keeps what makes it a cell: run keys (Ctrl/⌘+Enter, Shift+Enter, Alt+Enter), split at the cursor (Ctrl+Shift+-), kernel completions, the cell-position label, the line-number switch (Shift+L), go to line, and focus handles. A notebook shows many editors: the cell that is not visible or focused draws its source as plain highlighted text and mounts Monaco on focus or when it scrolls in. The CodeMirror packages and the shadow-root workaround are removed when the last user is gone. Notebook mockups still draw the CodeMirror look; the difference is listed in the parity allowlist with this section.

Built: `CodeEditor` keeps its props and `FocusHandle` and mounts `ui/TextEditor.tsx` (`cell` mode: as tall as its text, wrapping, no scrollbars, kernel completions through a Monaco completion provider, Tab as Jupyter's, line numbers on/off, `selectLine`, `offset`). The editor exists only for the cell being edited (a read cell is the static `pre.src`), so a notebook holds one Monaco; the chunk is fetched when the page is idle and a focus or line asked before it has loaded waits for it. The read face has a small Python tokenizer of its own (`views/notebook/highlight.ts`). The CodeMirror packages and the shadow root are gone. The completions list is Monaco's widget (named *Suggest*, not *Completions*); `agent-dock-grounded` lists that in the parity allowlist with this section.

### U9. New file and New folder in the Files tree (maintainer, 2026-11-25)

Built from `files-new.html` (+ `files-new.css`), **a draft mockup** made from `files.html` with the maintainer's authorisation, since no mockup drew the flow. It draws an inline name row in the tree, one level under the chosen folder (the folder of the open file, or the root): an input with the file or folder icon, Enter creates, Esc cancels, and a refusal in words under the input; states `#file`, `#folder`, `#error`. The maintainer should review it like any mockup; it changes only when the maintainer asks.

- `files.mkdir { path }` (new method) makes a folder, parents included, with the confinement of `files.create`: inside the project, never `.git`, never the project itself, never the ledger journal; an existing path is refused with `already exists`.
- A file name is one name; a folder name may hold `/` to nest. The app refuses an empty name, an absolute path, `.`, `..` and `.git` before asking, and shows the server's reason otherwise.
- After creating, the new file opens in its viewer (text for an extension no viewer knows); a new folder, and the folders on the way to it, open and the new one is selected. Choosing a folder in the tree now selects its row.
- The folder's context menu gains `New file…` and `New folder…`, which context-menus.html already lists.

### 10. The viewer of meshes (decided and built 2026-12-30)

It was proposed here as the first viewer of a plugin. It is built in, as the one of HDF5 is: nothing is installed, and its code is loaded with the first mesh that is opened.

- **What it reads.** STL, OBJ and PLY; and of VTK the first format (`.vtk`) and the XML ones (`.vtu`, `.vtp`, `.vts`, `.vtr`, `.vti`), as text or bytes, in either order of bytes, plain or packed with zlib or LZ4, in one or several pieces, with cells of any number of faces, which OpenFOAM writes. What is not read is named in the refusal; a file that is cut is never drawn by halves.
- **Our own readers, on the server.** `mesh/` reads a file on a thread and sends the page only its outside: of a volume of 2.7 million cells, 235,000 triangles, in about four seconds. vtk.js was not taken: it reads the whole file in the page, it is some megabytes, and a file of another computer (ADR-0108) could not use the same way. The readers were compared with VTK 9.7 itself on 702 files that it wrote, of 17 kinds of mesh, in points, cells, area of the outside, area of a cut and ranges: 700 are the same, and the other two are texts of six figures, whose rounding is the difference.
- **What is seen.** The mesh coloured by any of its numbers (of a vector, its size and its parts) in viridis; the sides of its cells, which fade when the cells are of a few pixels, since they would darken the colours; and a plane across an axis that shows the inside. It is drawn with no perspective, so lengths can be compared.
- **More than 600,000 triangles** are drawn with less detail, and the Details say so. The most that is read is 500 MB.
- **The habits of programs for meshes** (ADR-0109): the first button turns, the middle one moves, the second brings near, and so does the wheel.
- **The range of the colours by hand** (2026-12-30): the numbers of the first and the last colour are written under the drawing, as in the viewer of FITS, so that two runs are compared with the same colours. They stay when the file is written again.
- **For a paper:** *Save this view as a picture* writes a PNG on white with its scale of colours beside the file.
- **Left:** a series of times (`.pvd`), and arrows and lines of flow. ParaView does them, and the file opens there from the same menu.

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
5. **Manuscript as a viewer** with its contributions [U2, U8] (mockup needed). Then retire the Manuscript route, its rail entry and its baselines (maintainer's request).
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
- Where viewer contributions to the side panel are drawn, given that `files.html` puts the tree there. **Decided (the maintainer, recorded 2026-11-25): as a second section under the tree**, as the Outline of `docs/design/mockups/files-manuscript.html` already draws it. A viewer's contributions (outline, chart settings, column summaries) are that section; the host does not replace the tree.
- ~~The Markdown WYSIWYG library.~~ Decided on 2026-12-30: ProseMirror, see “Writing in the page of a Markdown file”.
- Unifying notebook edits (ADR-0052) with text proposals.
- Whether the note index follows `locations.notes` of `project.yaml` (ADR-0025) instead of a fixed `notes/` (principle 2 against ADR-0030).

## Mockups needed from the maintainer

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

## Amendment 2026-12-09: the CSV table shows only the data

The maintainer, 2026-12-09: "The CSV viewer should be more minimal, it should only show the data." Asked what that meant, the maintainer chose **an editable table, without the summary**.

**Removed**

- The per-column summary rows above the data: SPREAD (with the distribution bars and "N unique"), TYPE, MISSING, MIN and MAX.
- The filter row under the column heads (the grid's own row of filter cells).
- The column summary in the dock (a summary tab or panel for a CSV, with its empty text "Open a CSV file to see its column summary."). Checked on 2026-12-09: no mockup draws it and the app has no such tab or panel (the Files dock holds the Agent, Review and Claim panels), so there was nothing to delete there; only its unused styles (`.colsum`, `.top-values`) went.

**Kept**: the editable spreadsheet table (Jspreadsheet CE, §"CSV table: Jspreadsheet CE") with its column heads, row numbers, sorting, the cell, row, column and corner context menus and editing; Find in table; the minimal bar (Save, the Table / Text switch); the file facts line, Copy path, Open in notebook and the foot line. The per-column Filter dialog and its menu items (*Filter…*, *Clear filters*) stay, because the mockups draw them in the column menu and in the `#filter` state; only the filter *row* is gone,.

**Mockups.** Because the maintainer asked, the mockups changed here, and only by what the decision removes: the "Column summary" table is out of `files.html`, `files-csv-edit.html`, `files-csv-sheet.html` (all ten states), `files-tree-actions.html` and `files-new.html`, with its CSS in `files.css` (`.summary`, `.spark`, `.ty`, `.miss`, `--sum-h`). The head row now sticks at the top of the grid (`top: 0`), and the menus and the filter dialog of `files-csv-sheet.html` moved up by the summary's height (148 px), so that each still opens at the cell, row number or head it belongs to.

**Server.** The summary was a field of the `files.read` result for a CSV (`summary`), computed by `summarizeColumns`. No agent tool or other caller reads it, so `summary` was removed from that result, from its schema in `methods.ts` and from its tests. Left in place: `documents.ts` (`files.read2` facts for a CSV still carry `summary`; that file was outside the edit surface of this change) and `summarizeColumns` / `describeColumns` of `@kinquiria/formats` (`describeColumns` still gives the table its column kinds, which decide alignment; `summarizeColumns` is now used only by those facts). Removing both is a follow-up.

**This amends:** the sentence in §U3 that the summary above the table follows every edit, and the list of differences that names "a filter row under the heads". Neither applies any more.

## Amendment 2026-12-24: two files side by side, comparing, replacing in files, and the encoding of a text

- **Encoding and line endings.** A text is read in the encoding it has and saved in the same one; the person changes it, or the line ending, from the "…" of the file. Text that the chosen encoding cannot hold is refused in words, never written with other characters.
- **Two files side by side.** *Open to the side* (menus, Ctrl+Enter in the tree) and *Split* (Ctrl+\\) show two groups of tabs, beside each other or one under the other, two at most. The panels, Ctrl+S and the agent follow the side the person is in. The same file on both sides is one text. An empty side goes away.
- **Comparing.** *Compare with* (the other version on disk, what is saved, the last recorded version, another file) and the *Compare* button of a file that changed outside draw the differences in the place of the text, read only, through `ui/Diff.tsx`. Answering the question about the other version ends the comparison with it.
- **Replacing in files.** The search in files replaces, in one place, one file or all of them, with the result shown first and an *Undo*. A file with unsaved text is replaced in its open text and is not saved by it.
- **What the agent is told of a selection.** Lines and columns in a text; in a table the cells, as an RFC 7111 fragment by their place in the file. Never the content.
- **The editor.** Go to a place by its name (Ctrl+Shift+O), the words of the file while code is written, where a name is used, more languages (each one a small file loaded when it is needed), and two switches among its commands (Ctrl+Shift+P): the small picture of the text, and spaces and tabs.

## Amendment 2026-12-25: the viewer of HDF5 files

Decided on 2026-12-25 as worth building; §10 named it with the 3D viewer, which stays proposed. A `.h5` or `.hdf5` file opens in Files as `files-media.html#dataset` and `#dataset-axes` draw it.

- **Format.** A new format id, `hdf5` (`packages/formats`): by the extension, and by the bytes, so an `.h5` that does not start as HDF5 is `binary` and says that it has no viewer. Its default viewer is `hdf5`; *Open as* also offers the facts of the file.
- **The server reads, the page shows.** Three methods: `hdf5.tree` (every group and table of the file, with the shape and the type of a table and how many attributes it has; 5000 names at most, `truncated` beyond), `hdf5.window` (a page of one table as the text of its cells, from the row, the column and the place on each other axis that are asked; 100 by 20 when nothing is asked, 5000 cells at most; a page asked past the end is the last one) and `hdf5.attributes` (what is written about one table, as text; 100 attributes at most, and `more` beyond). Only the values of the page are read. The file is read where it is, a piece at a time: one of 6 GB answered in 25 ms with the same memory as a small one. The file is never sent to the page.
- **What is written about a group, or about the whole file** (2026-12-30, `#dataset-group`): many programs write there what a run was made with. The file and each group are named among the tables when they have attributes, and choosing one shows them in *Details*, as a part of a FITS file without numbers does. A group with none is not named: the paths of its tables say it. `hdf5.attributes` takes any of them.
- **What is shown.** Numbers, texts, names of an enumeration (the truth values of h5py), and records by their fields. One value is one row; a list is one column; of a table of more than two axes the last two are the rows and the columns, and the others are held at the place the person chooses, the first to begin with. An attribute is shown when it is numbers or texts of 32 kB at most; any other is named with the reason. A float of a width that JavaScript has no number for is of a kind that is not shown. A kind that is none of these (references, opaque bytes, variable-length lists, HDF5's own complex numbers), a table that holds no values, one packed with a filter the library was not built with (LZF, Blosc…) and one whose values are in other files are refused with the reason in words, in the place of the table.
- **Nothing outside the file is read** (ADR-0069, addition of 2026-12-25): the library sees a file system in memory that holds the open file alone. Links by name and links to other files are named in the tree and never followed.
- **The viewer shows what the mockup shows:** the tables of the file by their path; the chosen one in pages of 100 rows and 12 columns, with *Go to row*, *Earlier* and *More* for the rows and the columns, and a place for each other axis; and in Details the type of its numbers and its attributes. Groups and their attributes are not on screen, because the mockup has none; they need a mockup page first.
- **Not changed:** opening any file that is not text computes the `sha256` of all its bytes for `revision` (as for a video): a file of many GB takes seconds to open for that reason alone.

## Amendment of 2026-12-27: original data is protected, and what is deleted goes to the trash

Data that came from an instrument or from another group was as easy to change here as any text. A table had no version from before its first change, and a file deleted by mistake was gone.

- **Kept as it came.** A person says it in *Details*, for data and not for what is written here (manuscripts, notes, notebooks, maps, scripts). The project keeps the path, the date and the SHA-256 in `.kinquiria/originals.json`. The file is not changed or deleted from the application, by the person or by an accepted suggestion, and *Save a copy* is offered in its place. It can be renamed and moved, and stays protected.
- **Also on disk.** The file is read-only for the system, so a script that opens it to write fails with an error. That is not a lock: a program can take the file away and put another one there. The page then says that it is not as it came, by its fingerprint. A list that cannot be read stops the change; it does not mean that nothing is protected.
- **The agent is told.** A suggestion to change such a file is refused before it reaches the person, and the reason tells it to write a new file with a script.
- **A table keeps how it was before its first change here**, as one version with no limit of age. The later saves of a table are not kept one by one, because it is data and not text. *Compare with › The file as it came* shows what differs, and takes back one place or all of it. This row takes the place of *Copy path* in the menu of a table, which has eight rows; *Copy path* stays in the menu of the tree and in its shortcut.
- **What is deleted goes to the trash of the system**: files, kept results with their record, notes and maps. Electron's main process moves it, asked by the server over a port of its own, and only takes what is inside the project. The question says where it goes. If the trash does not take it (some network drives have none), nothing is deleted, and the same question then offers *Delete for good*. The server in a browser has no trash, and says that deleting cannot be undone.

## Amendment 2026-12-30: the viewer of FITS files

Decided on 2026-12-30. The pictures and tables of a telescope come in FITS, and nobody looks at them in a general viewer today: SAOImage DS9 opens them, and a person who writes in this application had to leave it. `.fits`, `.fit`, `.fts`, `.fz` and `.fits.gz` open in Files as `files-media.html#fits` and `#fits-table` draw them.

- **Format.** A new format id, `fits`: by the extension and by the first line, so one that does not start as FITS is `binary`. Built in, as the ones of HDF5 and of meshes are.
- **How it is read.** By a reader of our own (`workbench-server/src/fits`), a piece at a time where the file is; only a file packed whole (`.fits.gz`) is held in memory, up to 500 MB. Every kind of number of the standard, with its scale and its mark for "no number"; pictures packed in tiles by Rice or gzip, with or without the dither of decimal numbers; tables of bytes and of text, with lists of any length. HCOMPRESS and PLIO are refused by name. The tests compare it with files written by astropy 8.0.
- **What is seen of a picture.** The server sends the numbers on screen, at most 2048 along each side; of a larger box, the mean of each square. The page makes them light, so brightness and colours change at once. The first light is between the two numbers that leave out a quarter of a hundredth at each end; the curves have the numbers of DS9. A person who comes from it finds the wheel, the drag, the value and the place under the pointer, and the first row at the bottom.
- **The place in the sky** is said only for a plane that touches it (`TAN`) with nothing that bends it: for any other the pointer says the number and not the place, because a wrong place is worse than none.
- **The methods** `fits.open`, `fits.window` and `fits.picture`, also for the folders of another computer. `mesh.picture` became `files.picture`, that both viewers use.

## Amendment 2026-12-30: the viewer of molecules

Decided on 2026-12-30. A structure of the Protein Data Bank, a molecule of a drawing program or the box of a simulation opened as a page of numbers. They open in Files as `files-media.html#molecule` and `#molecule-small` draw them: `.pdb`, `.ent`, `.pdbqt`, `.pqr`, `.cif`, `.mcif`, `.mmcif`, `.sdf`, `.mol`, `.mol2`, `.xyz` and `.gro`.

- **Format.** A new format id, `molecule`, and it is text: "Open as text" shows it as it is written, and an agent reads it as any other. An `.xyz` that does not start with how many atoms it has is the points of a scanner, and is `text`.
- **3Dmol.js 3.0.0 draws it** (BSD-3-Clause, 0.6 MB, loaded with the first molecule). Our own reader was right for meshes and FITS, where the file must stay on the server and be sent in pieces; a molecule is some megabytes of text at most, and what is hard is the cartoon, the bonds that a file does not say and the odd lines of twelve formats, which that library has had corrected for ten years. Mol* was not taken: it is some five times larger and brings an interface of its own.
- **It runs no text.** The library can run a function that is written as text. The application never gives it one, the Content-Security-Policy would not run it, and the build takes that line out and fails if it is no longer where it was. Nothing is asked of the network: its own way to fetch a structure by its code is not used. Surfaces are left out: it computes them in a worker made from text, which the policy does not run either.
- **What is seen first.** A protein or a nucleic acid as the cartoon of its chains, with the rest as balls and sticks and with no water; a small molecule as balls and sticks, by element; a crystal with its whole cell, whose atoms come from the symmetry that the file says. It is turned with its longest side across the page.
- **The habits of its programs** (ADR-0109): the first button turns, the second and the wheel bring near, the middle one moves; the elements have the colours of Jmol, and the place in the chain goes from blue to red. Two exceptions: the wheel brings near in the same direction as in the other drawings of this application, and the B factor is in viridis, as every number here.
- **Several models** (a set of molecules, the models of NMR, the steps of a run) are gone through by their number. An atom that is pressed is marked, and the one under the pointer says how far from it is.
- **Limits.** Up to 16 MB, as any text. A structure of 59,000 atoms opens in about five seconds with no graphics card.

## Writing in the page of a Markdown file (2026-12-30)

The page of a Markdown file is written in, as in a word processor: words, headings, lists, tasks, tables, links and formulas (`files-text.html#markdown`). The file is still its text (§5).

- **ProseMirror, and no editor made on top of it.** Milkdown, TipTap and MDXEditor were the candidates. Each of them writes the *whole* file again from its own tree at every change, and that is what the gate of this ADR does not let pass: one changed paragraph would change the signs of all the others. What was needed from them is what they are made of, so the application takes that alone: the `prosemirror-*` packages (MIT) for the editing, and `mdast-util-*` and `micromark-*` (MIT), which the application already had for drawing Markdown, for reading and writing it.
- **Every block keeps the text it was read from** (`viewers/markdown/page/page-text.ts`). A block that is not touched is never written again. Of one that is touched only the lines that differ are put in, and in the manner of the file: its sign for lists, for emphasis, its fences. What is undone is as it was written. Each line keeps its own end of line.
- **What is written is read again before it is taken.** If the page would not read the same block from it, it is written in another way (a sign of money escaped, an empty line over a list).
- **What the page cannot write, it says so by keeping it as one piece**: the lines at the head of a file, HTML, definitions, notes at the foot, and any block that would not come back the same. It is drawn, and a press opens its text. A formula opens as LaTeX.
- **The gate** ran on 361 real Markdown files (this repository and the packages it uses; 15 000 blocks): none changed when it was not touched, and of 1 867 changes of one word none was lost and 8 touched more than one line (a title with a line under it, whose line grows with it). `markdown-page.test.ts` keeps the cases, with fixtures for the head of a file, links by name, formulas, tables and notes at the foot. The owner's own project was not used: tests never touch the owner's files.
- **The keys are those that people know** (ADR-0109): Ctrl+B, Ctrl+I, Ctrl+K for a link, Ctrl+Alt+1 to 3 for headings, Ctrl+Shift+7, 8 and 9 for lists, Tab for the next cell. The palette, which also has Ctrl+K, leaves that key to a text of Markdown and to the keys of Emacs; it is still on Ctrl+P. Tab leaves the page, except in a list, in a table and in code.
- **Not there:** find in the page (it is in Source), and pictures that are pasted or dropped.

## Viewers of others (2026-12-30)

The second part of section 9, a viewer that comes as a package with a manifest, is given up for now, for the reasons told in [ADR-0013](0013-desktop-workbench.md). The viewers of the domains are in the application.
