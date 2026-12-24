Make the Files view the document host of the project: one viewer per file type, editable where the type allows, over one generic document service. This implements [ADR-0060](../../docs/decisions/0060-project-files-open-in-one-viewer-per-type-and-are-editable.md).
Branch: one feature branch per phase (`feat/doc-host-<phase>`). Delivery: local work units; nothing is pushed without the owner. Runners: `node --test`, `tsc --build`, Vite, Playwright parity and screenshots, Biome.

**Status (2026-11-25): ADR-0060 accepted by the owner; S1 to S5 (server side and Electron main) and R1 to R3 (renderer, no visible change) are built, see `## Observed`. Everything else is not started.** On 2026-11-03 the owner had asked for design and documentation only.

## Specs (the owner's words)

S1. "El primer problema que tiene este navegador es que es de solo lectura, y deberia ser editable. Dependencia de la representacion de tipo de archivo deberia haber una forma de editarlo. por ejemplo ese csv, por defecto se ve en modo tabla pero si quisiera editar algun valor, deberia haber alguna forma de hacerlo, de ser posible un editor amigable."
S2. "de forma general para la edicion de texto quiero integrar el editor de microsoft Monaco tanto para esta seccion como para la de escritura de documentos reemplazando el que tenemos diseñado. […] mejor soporte de intelisense […] una API mucho mejor que puede ser util para conectar las piezas de todo el sistema."
S3. Types for now: CSV tables, images, PDFs, text files, Markdown.
S4. "cada uno necesitara un visualizador independiente, y para los desconocidos todos se trataran como texto siempre que no sean binarios"
S5. "los binarios que no sean imagenes, o multimedia en general, que se abran con la aplicacion del sistema."
S6. "tambien tendriamos archivos de visualizacion cientifica tipo vtk, vtu, stl […] un visualizador 3d, pero ese lleva su pensamiento dedicado, no estaria mal dejarlo propuesto"
S7. "necesitamos construir una arquitectura que permita de forma simple agregar nuevos visualizadores de archivos segun el proyecto vaya creciendo"
S8. "podemos eliminar la pestaña de manuscrito, ya que se integraria directamente en el arbol de archivos de proyecto y se activa segun el tipo de archivos, ejemplo archivos latex o markdown"
S9. "el investigador es el que estructura las carpetas de su proyecto […] Nuestra aplicacion simplemente se adapta al flujo de trabajo del investigador. por lo que una estructura de carpetas fija no es viable."
S10. "para el visor de csv deberia existir la opcion de graficar. en lugar de mostrar la tabla mostrar un grafico, eso para mi es una opcion del panel lateral donde por ejemplo yo pudiera decir hacer grafico y decidir que [columna] es el eje X y que [columna] el eje Y"
S11. "si hubiera un editor wysiwyg de markdown ese podria ser el modo de visualizacion del mismo."
S12. "cuando escribamos bien el codigo quede un codigo que luego podamos extender con facilidad a otros tipos de archivos sin tener que reescribirlo todo de nuevo […] esta es una de las partes centrales donde el investigador crea su trabajo mediante la integracion de todas las herramientas"
S13. "la idea es solo pensar en lo que tenemos que desarrollar y escribir el ADR bien detallado y toda la documentacion para desarrollarlo. no desarrollar nada de momento"
S14. "para archivos de codigo que tengamos soportado en el modulo de desarrollo (ahora notebooks) lo que sale es un boton de abrir en notebooks." Then: "cuando se clickea un archivo en el arbol de archivos y este es un notebook, entonces se podria visualizar en vista solo lectura el notebook renderizado, y tener algun boton de accion de abrir en notebooks, para que entonces se abre el mismo archivo en el espacio de trabajo de los notebooks y ahi es el lugar donde estos son editados" (ADR-0060 §4a).
S15. "los mapas mentales tienen su espacio de trabajo, si se abre desde el visor de archivos entonces tiene el mismo comportamiento que los notebooks, se abre en solo lectura renderizado en Files, y con una accion de abrirlo en su espacio de trabajo si se quiere modificar" (ADR-0060 §4a).
S16. "lo que no se puede es que se salte de un espacio de trabajo para otro, eso lo debe controlar el usuario. porque un click erroneo puede cambiar el espacio de trabajo perdiendo todo el hilo de pensamiento" and "no me gusta mucho abrir pestañas en segundo plano. podria salir un dialogo diciendo, abrir en... con un check de recordar siempre […] dejarle la libertad al usuario de decidir, y por supuesto esto llevaria un setting en la configuracion para poderlo resetear" (ADR-0060 §4b).

## Common rules (every unit)

- **Read ADR-0060 first, then the ADRs it cites for your unit.** ADR-0060 is the spec of the architecture; the mockups are the spec of the UI (CLAUDE.md rule 1).
- **UI units (`U*`) cannot start before their mockup unit (`M*`) is done and accepted by the owner.** The task text names the mockup files, requires CLAUDE.md rules 1 and 2, and forbids deliberate differences. A worker that finds the mockup impossible to follow returns `interaction_required`.
- **Refactor units (`R*`) change no visible output.** The aria baselines under `tests/ui/aria/` and `src/parity.spec.ts` must pass unchanged, without regeneration. A baseline that needs regenerating means the unit changed behaviour, and that is a defect.
- **Test-first** for every behaviour: record the RED, then the GREEN.
- **One component per piece of UI.** Never copy a viewer to vary it; give it a mode or a contribution.
- **Never import from a viewer into another viewer, or from a viewer into the host.** The host knows viewers only through the registry.
- **No network installs and no lockfile change** without the owner. The new dependencies (Monaco, a Markdown WYSIWYG, ECharts) each need the owner's word and a licence and version check in the registry, recorded in the unit's `## Observed`.
- **Server writes keep `workspacePath` confinement.** Every new write or stream method has tests for `..`, absolute paths, NUL bytes, symlinks at any level, and paths inside `.git`.
- **Checks:**
  - `node_modules/.bin/tsc --build`;
  - `node --test` on the packages touched;
  - `pnpm --filter @kinquiria/ui-tests exec playwright test` on the specs of the screens touched, with `src/parity.spec.ts` for every UI unit;
  - `node_modules/.bin/biome check .` at the baseline.
- **Do not commit.** Fill `## Observed` with what was built, the RED and GREEN, and what remains open. Return a summary of at most 1.5k tokens.

## Dependency graph

```
R1 registry ─┬─> R3 host buffer ──> U1 Monaco text ──> U2 manuscript viewer ──> U8 retire Manuscript route
             │                                    └──> U3 CSV edit ──> U4 CSV chart
             │                                    └──> U5 Markdown WYSIWYG
S1 formats ──> S2 document service ──> S3 stream ──> U6 image/media/binary/open-with
                                   └──> S4 aliases ──> U7 notebook preview + Open in Notebooks (after A3, M7)
R1 ──> A3 file action registry ──> U7, U10 (Open in Maps, after M9), U6 (Open in system application)
                                   └──> S5 associations ──> U9 Open as…
A1 locators ──> A2 proposals by format (after U3)
M1…M10 mockups gate the U units, as named in each row.
```

## Tasks

Columns: id | specs | depends on | status | what, and the evidence that closes it.

### Server

S1 | S7,S12 | — | done 2026-11-25 | **Pure format package.**
- Create `packages/formats` (no Node I/O, importable by both server and renderer). Move `workbench-server/src/csv.ts` into it.
- Add `FormatId`, the extension table, `sniff(bytes)` (a NUL byte in the first 8 KB, or invalid UTF-8, means binary), and per-format `validate` (wrapping `validateCanvas` and the nbformat validator, which stay where they are and are re-exported).
- CSV: `parse` keeps every cell's byte range, quoting and the line ending; `applyCellEdits(text, edits)` rewrites only the edited cells (ADR-0060 principle 5).
- Tests: a round trip with no edits returns the same bytes, over fixtures with CRLF, BOM, quoted newlines, `""` escapes, TSV, ragged rows and a missing final newline. An edit changes only the bytes of its cell.

S2 | S1,S7 | S1 | done 2026-11-25 | **Generic document service** (`workbench-server/src/documents.ts`).
- Adds `files.read` v2, `files.write`, `files.create`, `files.rename` and `files.delete` (schemas in ADR-0060 *Protocol*).
- One `revisionOf` and one atomic write, moved out of `manuscript.ts`, `map.ts` and `notebook.ts`.
- `files.read` v2 returns `format`, `candidates`, `facts` and the content, by the format's loading.
- `files.write` validates with the format first, answers `conflict` with `data.revision`, and emits `files.changed` with `revisions`.
- The old `kind`-tagged `files.read` result keeps working until R2 switches the renderer (both shapes under one method with `version: 2` in params, or a new method name, decided in the unit and recorded).
- Tests: conflict, validation refusal per format, atomicity (a crash between temp and rename leaves the old file), confinement (Common rules), and delete refusing a directory that is not empty.

S3 | S5,S6 | S2 | done 2026-11-25 | **Byte stream.**
- `files.stream` (Electron: a privileged `kq-file:` scheme registered in `main/main.ts`, `Range` support, the project's confinement; browser build: an HTTP route on the existing token).
- `reader.read` becomes a client of the same reader, with no change to its contract.
- CSP in `renderer/index.html`: add `kq-file:` to `img-src`, `media-src` and `connect-src`, and add `worker-src 'self'` (for U1). Record the new policy in ADR-0060.
- Tests: range reads, 416 on a bad range, confinement, a non-project path refused, MIME by format.

S4 | S12 | S2 | done 2026-11-25 | **Aliases.**
- `manuscript.save`, `map.save` and `notebook.save` become thin calls into `files.write`. `manuscript.changed`, `map.changed` and `notebook.changed` are emitted from the same place as `files.changed`.
- No change in their results or errors. The existing server tests of the three services pass unchanged, and that is the evidence.

S5 | S8,S9 | S2 | done 2026-11-25 | **Associations in `project.yaml`** (ADR-0025).
- A new optional `viewers` key: a list of `{ glob, viewer }`, first match wins, unknown keys kept.
- Read by `files.read` to choose `format` and a preferred viewer. Written by a new `project.viewers.set`.
- Defaults are not written to the file; they live in code (`.tex` → manuscript, `.md` → markdown).
- `locations.manuscript` (ADR-0025 decision 3) makes its main file open in the manuscript viewer and is what `manuscript.build` builds.
- Tests: precedence (association over extension over sniff), a broken glob reported, not thrown; the file kept byte for byte outside the edited key.

### Renderer, no visible change

R1 | S4,S7 | — | done 2026-11-25 | **Viewer registry.**
- `renderer/viewers/types.ts` (`ViewerDefinition`, `ViewerProps`, `HostApi`, `Contributions` as in ADR-0060 §4) and `renderer/viewers/index.ts`.
- The five `case` branches of `views/files/FileViewer.tsx` become `viewers/text`, `csv`, `image`, `pdf` and `binary`, each lazy. `FileViewer.tsx` resolves through the registry only.
- Contract test (`test/viewer-registry.test.ts`):
  - ids unique;
  - every `FormatId` has at least one viewer;
  - every viewer has a default mode;
  - `priority` breaks ties deterministically;
  - no viewer module imports another viewer or `views/files/*` (checked by reading the import graph).
- Evidence: the aria baselines `files-*` and the parity of `files` pass unchanged.

R2 | S12 | R1, S2 | done 2026-11-25 | **Renderer on `files.read` v2.** `useFile` reads `format`, `facts` and content. The `kind` union leaves `views/files/types.ts`. Evidence: the same files baselines pass unchanged.

R3 | S1,S12 | R2 | done 2026-11-25 | **The host's document buffer.**
- `DocumentHandle` (ADR-0060 §5) and a per-tab store in the host: dirty, save (Ctrl+S), conflict.
- `ConflictCard` moves from `views/manuscript/` to `ui/` and stays one component. It is used by the manuscript, the map (`MapShell` renders it today) and the host.
- Nothing is editable yet, so nothing changes on screen.
- Tests: switching tab keeps the buffer; an outside change of a clean file reloads it; an outside change of a dirty file keeps the edit and marks a conflict on save.

### Mockups (the owner's pages; a worker may draft, only the owner accepts)

M1 | S1,S2 | — | pending | `files.html` text file in Monaco: modified mark on the tab, save, the conflict card, the status bar's line and column, and a file too large to edit (read-only notice).
M2 | S1 | — | pending | `files.html` CSV editing: active cell, edit in place, add and delete rows and columns, the Table/Text/Chart mode switch, undo, and a CSV too large to edit.
M3 | S10 | M2 | pending | `files.html` CSV chart: where the chart settings live (the side panel holds the tree in `files.html`; the owner decides between a second section, a panel that replaces the tree, or the dock), chart type, X and Y columns, group by, scale, *Save chart*, and the exported caption with *n* (ADR-0013 decision 9).
M4 | S11 | — | pending | `files.html` Markdown: WYSIWYG with its formatting toolbar, Code, Split, front matter shown and kept.
M5 | S5 | — | pending | `files.html` image, PDF (the Reader inside Files, or a link to it), audio and video, and a binary with *Open in system application*.
M6 | S8 | M1 | pending | The manuscript as a viewer inside `files.html`: outline, Build, Proposals and Comments placed in the host's slots. `manuscript.html` stays until U8.
M7 | S14 | — | pending | `files.html` with an `.ipynb` selected: the notebook rendered read-only (cells, Markdown, outputs, no run or edit controls) and the *Open in Notebooks* action in the viewer toolbar and in the tree's context menu. `notebook.html` is unchanged; it may need to show that it was opened from Files (the owner decides). 
M9 | S15 | — | pending | `files.html` with a `.canvas` selected: the mind map rendered read-only (cards, edges, groups, minimap, zoom; no edit tools) and the *Open in Maps* action in the viewer toolbar and in the tree's context menu. `map.html` is unchanged.
M10 | S16 | — | pending | The *Open in …* dialog (title, the line that the current workspace stays as it is, Cancel, Open in …, *Remember my choice*), drawn in `files.html` over a notebook preview. A Settings page or section (in `settings.html` or a new `settings-*.html`, the owner decides) listing remembered destinations with *Forget* and *Forget all*.
M8 | S7 | — | pending | *Open as…* and *Always open files like this with…* (context menu of the tree and of the tab).

### Renderer, visible

U1 | S2,S3 | R3, S3, M1 | done | **Monaco and the text viewer.**
- `ui/TextEditor.tsx` as the only wrapper of Monaco, and `renderer/languages/` with the registry and the first languages: plain, Markdown, JSON, Python, LaTeX tokenizer.
- Vite bundles the workers; Monaco is its own lazy chunk; the main chunk does not grow (measured and recorded).
- Editing and saving any text file from Files.
- Evidence: parity of the M1 states, both themes, with screenshots looked at by the orchestrator.

U2 | S8 | U1, M6 | done 2026-11-25 | **Manuscript viewer.**
- `viewers/manuscript` over `TextEditor` with the LaTeX language.
- Its contributions: outline, Build, Proposals, Comments. The existing `Proposals`, `DecideDialog` and `BuildPane` are moved, not copied.
- The citation completion provider from the project's libraries is the first integration provider.
- Evidence: parity of M6, plus every behaviour of `manuscript.spec.ts` passing against the viewer inside Files.

U3 | S1 | R3, S1, M2 | done | **CSV editing.**
- Table mode with cell editing through `applyCellEdits`, a virtualised body for large files, and the Text mode as `TextEditor` on the same buffer.
- Evidence: parity of M2; an e2e journey that edits a cell, switches to Text, sees the edit, saves, and the git diff of the fixture shows one changed cell only.

U4 | S10 | U3, M3 | done (ADR-0072) | **CSV chart.**
- ECharts (ADR-0013 decisions 9 and 15), loaded lazily, inside the chart mode.
- Settings in the slot M3 chose. *Save chart* writes a `chart` spec where the researcher chooses, which opens in its own viewer. Export with caption and *n*.
- The chart spec format (schema with version) is decided in this unit and recorded in ADR-0060.

U5 | S11 | R3, M4 | partly (page, source and both; writing in the page waits for a library) | **Markdown viewer.**
- WYSIWYG, Code (`TextEditor`) and Split on one buffer.
- **Gate before adoption:** the candidate library (Milkdown, TipTap or MDXEditor) must pass a round-trip test over every `.md` of the owner's project p1, and over the fixtures with front matter, wikilinks, math, tables and footnotes. No edit means the same bytes; one edited paragraph changes only that paragraph. The test and its result are recorded before the library is added.

U6 | S5 | S3, M5 | done | **Image, PDF, media and binary in Files.**
- Images and media through `kq-file:`.
- PDF opens the Reader (ADR-0056) as M5 decides.
- A binary that is not image or media shows *Open in system application*: Electron `shell.openPath` through a new host method (the bridge, not the renderer). It is drawn unavailable in the browser build with its reason.

U7 | S14 | S4, A3, A4, M7 | done | **Notebook preview in Files and *Open in Notebooks*.**
- `viewers/notebook-preview` renders an `ipynb` read-only with the components of `views/notebook` (`CellView`, `Outputs`, the Markdown cell) in a read-only mode, not copies. That mode: no editor focus, no run, no kernel request, no toolbar of the notebook.
- *Open in Notebooks* is a file action from the notebook workspace. It opens `#/notebook?path=<path>`, a new deep link that `route.ts` parses the way it parses the Reader's.
- Evidence:
  - parity of M7, both themes;
  - an e2e journey: click the `.ipynb` in the tree, see it rendered, press *Open in Notebooks*, edit and save there, and see the Files preview follow through `files.changed`;
  - the notebook specs unchanged.

U10 | S15 | S4, A3, A4, M9 | done | **Mind-map preview in Files and *Open in Maps*.**
- `viewers/map-preview` renders a `.canvas` read-only with the components of `views/map`, in a read-only mode, not copies. That mode allows pan, zoom and the minimap. It has no drag, no edit, no context menu actions that change the map, and no agent proposals to decide.
- *Open in Maps* is a file action from the map workspace. It opens `#/map?path=<path>`, a new deep link.
- Evidence:
  - parity of M9, both themes;
  - an e2e journey: click the `.canvas` in the tree, see it rendered, press *Open in Maps*, move a card and save there, and see the Files preview follow;
  - the map specs unchanged.

U8 | S8 | U2 | done 2026-11-25 | **Retire the Manuscript route and rail entry** (owner's request).
- `#/manuscript` redirects to the main manuscript in Files.
- Remove `manuscript.html` from the parity map only when the owner retires the mockup.
- Regenerate the affected aria baselines and say which, and why.

U9 | S9 | S5, M8 | done | ***Open as…*** and the association write, from the tree and the tab.

### Agent and integration

A1 | S12 | R1 | done 2026-12-24 (text and cells; ADR-0060 amendment) | **Locators from viewers.**
- `HostApi.publishSelection` and the locator kinds of ADR-0060 §7, in `packages/formats` (pure), with the CSV RFC 7111 selector.
- The dock agent of Files receives the current selection as its "this".
- Tests: each viewer's selection to a locator and back, over fixtures.

A2 | S12 | A1, U3 | pending (manuscript only; data files left) | **Proposals by format.**
- `ProposalChange` gains `csv-cells` (core contract and validator, ADR-0013 decision 4), applied with `applyCellEdits`.
- Each viewer draws its proposals: a diff in Monaco, highlighted cells in the table.
- `manuscript.decide` becomes `proposals.decide`; the old name stays as an alias.
- The notebook's own gate (ADR-0052) is untouched.

A3 | S14,S7 | R1 | done (through the menus of the file) | **File action registry** (ADR-0060 §4a).
- `renderer/actions/types.ts` and `renderer/actions/index.ts`: `{ id, label, icon, formats, when, run }`. The host draws applicable actions in the viewer toolbar and in the context menus of tree and tab, in the places the mockups draw them.
- Workspaces register their actions. No viewer imports an action, and no action imports a viewer.
- Contract test: ids unique, `when` pure, each action names at least one format.
- *Open in system application* (U6) and *Open in Notebooks* (U7) are the first two.

A4 | S16 | A3, M10 | done 2026-12-24 | **Workspace switch guard** (ADR-0060 §4b).
- `openInWorkspace(target, path, at?)` is the only way to move into another workspace. It shows the dialog, or applies a remembered *Open*.
- Remembered choices go through the settings store in the configuration folder, by new methods `workspaces.remembered.list` and `workspaces.remembered.forget` (one destination, or all). The Settings section reuses the layout of `NotebookPermissions`, and nothing is copied.
- Each workspace keeps its state when left: tabs, scroll, selection, side panel, dock conversation. It is kept in renderer memory for the session.
- Tests:
  - a static check fails on any route change into another workspace outside `openInWorkspace`;
  - *Cancel* with the box checked remembers nothing;
  - *Open* with the box checked skips the dialog next time, for that destination only;
  - *Forget* brings the dialog back;
  - an e2e journey: work in Files, open a notebook preview, press *Open in Notebooks*, cancel, and nothing moved; press it again and open; come back to Files and find the same tab, scroll and dock.
- U7 and U10 depend on this unit: their *Open in …* actions call `openInWorkspace`.

### Proposed only

P1 | S6 | — | proposed | **3D viewer** (`.vtk`, `.vtu`, `.stl`): its own ADR first (ADR-0060 §10). It is the first plugin viewer and the test of §9's sandboxed frame.

## Open questions for the owner

Ask one at a time, when the unit that needs the answer is next.

- Q1 (before U1): does Monaco also replace CodeMirror in notebook cells?
- Q2 (M3): where the chart settings and the manuscript outline live, given that the side panel holds the tree.
- Q3 (U5): the WYSIWYG library, after the round-trip gate.
- Q4 (U8): retire `manuscript.html` itself, or keep it as the drawing of the manuscript viewer.
- Q5 (later): unify notebook edits (ADR-0052) with proposals; and whether the note index follows `locations.notes` of `project.yaml` instead of a fixed `notes/`.

## Log

L1. 2026-11-03: the owner's requests S1–S13 in one conversation. The architecture is ADR-0060.
L2. Survey (orchestrator, read only): `manuscript.ts`, `map.ts` and `notebook.ts` each repeat `revisionOf` and the temp-file write; `files.read` is a closed `kind` union decided by extension; the Reader reads PDFs in base64 chunks; the CSP is `script-src 'self'`, `img-src 'self' data:`; `project.yaml` already has `locations` for `manuscript`, `notes`, `maps`, `notebooks` and `data` (ADR-0025 decision 3); `files.html` puts the tree in the side panel.
L3. Corrections during design: the chart library is not a new decision (ADR-0013 decisions 9 and 15 chose ECharts); viewers as plugins by media type is already ADR-0013 decision 11.

## Observed

### S1, S2, S4 (2026-11-25, server side only; nothing committed)

**Built**
- `packages/formats` (workspace link only; `pnpm install --offline` changed `pnpm-lock.yaml` by the new importer `packages/formats` and the `link:../formats` of the server, nothing else). Holds `csv.ts` and `latex-outline.ts` moved from the server (with their tests, `git mv`), `csv-document.ts`, `formats.ts`, `index.ts`.
- CSV document: every cell keeps its range (UTF-16 offsets into the original text, BOM included), its quoting and the line ending of its record; blank lines are kept. `parseCsv` is now derived from the same parse, so there is one reader. `applyCellEdits(text, edits, delimiter)` rewrites only the edited cells: a quoted cell stays quoted, a new value is quoted only if needed, an edit past the end of a ragged row appends the cells it needs, a row that does not exist or a cell edited twice is refused.
- `formats.ts`: ids `text markdown latex csv ipynb canvas image pdf media binary`, extension table, `sniff` (NUL in the first 8 KB, or bad UTF-8; a character cut by the end of the head is not a fault), `formatOf`, `candidatesOf`, `mediaTypeOf`, `delimiterOf`, `validateContent(format, text, validators)`. The nbformat and canvas validators stay in the server and are passed in (the package cannot import the server).
- `workbench-server/src/documents.ts`: `files.read2`, `files.write`, `files.create`, `files.rename`, `files.delete`; the one `revisionOf`, one atomic write (`commit`), one atomic creation (`writeNew`). Schemas in `methods.ts`; wired in `server.ts`.
- S4: `manuscript.save`, `map.save`, `notebook.save` keep their validation and refusals and end in `documents.commit` (the same function `files.write` ends in); `map.create` uses `writeNew`; the three services share one `DocumentService` in the server (and make their own when built alone, so their tests construct them unchanged). Typed `*.changed` events and `files.changed` (now with `revisions`) are emitted from one callback in `server.ts`.

**Decisions recorded in ADR-0060 Implementation:** `files.read2` as a new method name (`files.read` untouched, so the renderer needs no change and tsc stays green); delete's `revision` optional (required for a file); `absent` as the revision of a gone path; mutating methods also refuse paths outside the project (the harness admits library roots), `.git`, and `ledger/journal`; aliases do not call `files.write` itself, to keep their errors.

**Deviation from the task text:** the renderer's `latex.ts` has no outline logic (it is CodeMirror highlighting); the outline lived in the server's `latex-outline.ts`, so that is what moved to `packages/formats`. `latex.ts` and the renderer are untouched.

**RED then GREEN**
- RED: `tsc -p packages/formats` failed with `TS2307 Cannot find module './csv-document.js'` and `'./formats.js'` before they existed; likewise `./documents.js` for `documents.test.ts`.
- GREEN: `node --test packages/formats/dist/*.test.js`: 35 pass, 0 fail (includes the 18 moved CSV and outline tests). One test first failed because it was wrong (a quoted cell stays quoted on edit): corrected, not the code.
- `node_modules/.bin/tsc --build`: clean.
- `node --test` over `packages/workbench-server/dist/*.test.js` except the kernel tests: 588 pass, 0 fail (`KINQUIRIA_PYTHON` not set; `kernel.test.ts` and `kernel-wiring.test.ts` not run). `manuscript.test.ts`, `map.test.ts`, `notebook*.test.ts` and `files.test.ts` are unchanged and pass. `files.test.ts` "a burst of writes produces one debounced files.changed" failed once in the full parallel run and passed 3 of 3 alone: a timing flake of the watcher, not touched by this work.
- Two existing tests changed, both because the contract changed on purpose: `contract.test.ts` now exercises the five new methods and, in the notebook-only run, expects `files.changed` among the events a save emits.
- Evidence lines: round trip over 15 fixtures (plain, CRLF, lone CR, BOM, quoted newline, quoted CRLF, `""` escapes, ragged, no final newline, blank lines, unterminated quote, TSV, empty, only newline, mixed endings); an edit of every cell of every fixture changes only its bytes. Documents: conflict with `data.revision`, validation refusal for canvas and notebook (JSON and schema) and NUL, no temporary left after a failed rename, two writes at one base revision (second conflicts), delete refusing a non-empty directory, confinement of write, create, rename (from and to), delete and read against `..`, absolute, NUL, symlink file, symlinked directory, symlink inside a real folder, `.git` and `ledger/journal` (messages checked for not echoing content or paths).
- `biome check` on the touched files: clean (3 infos in other, untouched test files, as before).

**Open**
- Kernel tests were not run here.
- S3 (stream), S5 (associations), R1 to R3 and all U units are not started. `files.read` (old shape) is to be removed at R2.
- `files.rename` of a folder announces each file under it; a very large folder would emit a long `files.changed`.
- The `rename` of a file is link-then-unlink (never replaces a target); for a folder it checks the target first and then renames, which has a small race window.
- `files.read2` hashes the whole file for pdf, media, image and binary (streamed, not held in memory); fine for now, to revisit with S3.

### R1, R2, R3 (2026-11-25, renderer, no visible change; nothing committed)

**Built**
- `renderer/viewers/types.ts` (`ViewerDefinition`, `ViewerProps`, `HostApi`, `Contributions`, `DocumentHandle`) and `viewers/index.ts` (`VIEWERS`, `viewersFor` by priority then id, `viewerFor(format, preferred?)`). Five lazy viewers, one folder each: `text` (text, markdown, latex, ipynb, canvas), `csv`, `image`, `pdf`, `binary` (binary, media). `viewers/shared/legacyRead.ts` is the only shared code. `FileViewer.tsx` is the host chrome (title, meta, find, copy path, actions, notices, conflict card) and resolves the body through the registry only.
- R2: `views/files/documents.ts` is `DocumentStore`, pure of React, over `files.read2` (asked with `maxBytes` 512 KiB, the old default, so the truncation note of a long text stays); `useFile(store, path)` reads it with `useSyncExternalStore`. The `kind` union and `Content`/`CsvContent` types are gone from `views/files/types.ts`; `baseName`, `dirName`, `formatBytes` moved to `ui/paths.ts` and are re-exported.
- R3: one buffer per open tab in `DocumentStore` (kept while another tab is shown, dropped on close), `dirty`, `save` (`files.write` at the base revision, or at the revision the person chose to overwrite), `conflict`, and Ctrl+S in `FilesShell`. `files.changed` goes to the store with its `revisions`: an unnamed revision is learned with `files.read2` `maxBytes: 1`; own echoes are ignored; a clean buffer reloads; a dirty one keeps its text and gets `conflict`; a save refused with `conflict` also sets it. `ConflictCard` moved with `git mv` to `ui/ConflictCard.tsx`, one component for manuscript, map, notebook and the host (`FileViewer` renders it; it cannot show today because nothing edits). `ui/Facts.tsx` holds `Facts` and `BinaryFacts` (shared by pdf, binary, image, text). Nothing is editable, so no dirty mark, Save button or Monaco was drawn.

**Deviations, all to keep the screen identical**
- `files.read2` carries no CSV rows, no image bytes and no text above the offer, and the app cannot parse CSV (it does not depend on `@kinquiria/formats`; no new dependency was allowed). The viewers `csv`, `image` and `text` (above the offer, and for ipynb/canvas whose content is JSON) therefore also ask the old `files.read` through `host.request`. **`files.read` stays on the server until S3 (stream) and a `@kinquiria/formats` dependency in the app exist**; the one-line change is the workspace dependency plus `parseCsv` in the csv viewer.
- `ViewerDefinition` has a pure `contributions(document)` (meta under the title, status-bar end, a search box, the unavailable actions) and `scrolls`, and `ViewerProps` has `find`, because the host must draw that chrome before a viewer's code has loaded and the aria baselines must not flash. `HostApi.contribute`, `publishSelection` and `openPath` of ADR-0060 §4 are not built yet (no consumer); `HostApi` has `request` only. Decide at U1/A1.
- A text of 512 KiB or more that is not valid text for the old read, or a csv above 16 MiB, shows facts or nothing, as a rare edge; the meta line "N lines" of a notebook or canvas (valid JSON) is no longer shown, because the host has no raw text for it. Neither is in a fixture.
- Edited outside the unit's surfaces, by necessity: the one-line import of `ConflictCard` in `views/notebook/NotebookShell.tsx`.

**RED then GREEN**
- RED: `node --test test/document-store.test.ts test/viewer-registry.test.ts` failed with `ERR_MODULE_NOT_FOUND` for `views/files/documents.ts` and `viewers/index.ts`. After building, the import-graph test was proven live by adding to a viewer an import of another viewer, then one of `views/files/types`: it failed both times.
- GREEN: 7 buffer tests (switch tab keeps the buffer; clean outside change reloads; unnamed revision learned; dirty outside change keeps the edit and marks the conflict, save refused, overwrite wins; refused save marks the conflict; save at the base revision and own echo ignored; subscribers and failed read) and 8 registry tests pass. `node --test test/*.test.ts` in `packages/workbench-app`: 533 pass, 0 fail. `tsc --build` clean. `biome check` on the touched files: clean (one pre-existing unused-parameter warning in the moved CSV code).
- Playwright (`tests/ui`): I ran files, files.contract, manuscript, manuscript.contract, map, map.contract and parity in both themes on my tree (56 failed, 132 passed) and the same specs, light only, on a copy of HEAD built without my change (26 failed, 67 passed). **The baselines do not pass at HEAD**: the same tests fail with the same diffs (the Environments link is not disabled any more, tree rows say `data/` where the baseline says `""`, the manuscript editor textbox is not found, `parity manuscript`, `map`, `Settings models`, `startup`). The `files-csv` and `files-image` diffs on my tree are line for line the ones at HEAD. No baseline was regenerated. The only new failure was `files.contract.spec.ts`, which asserted `files.read`; it now asserts `files.read2` and the formats csv, text, binary and image, and passes in both themes. Dark was not run at HEAD; the dark failures on my tree are the mirror of the light ones.
- Screenshots were not taken: there is no visible change and the unchanged-baseline evidence above is what the task asked for; the baselines themselves are stale and need the owner's decision before they can serve as evidence.

**Open**
- Stale baselines and the failing manuscript editor, map and parity specs at HEAD (not touched here).
- `files.read` removal, the `@kinquiria/formats` dependency in the app, `HostApi.contribute`/`publishSelection`/`openPath`.
- No "Unsaved changes" dot in `OpenFiles` or Save button (M1 pending). Closing a tab drops its buffer without asking; revisit when files become editable.

### S3, S5 (2026-11-25; nothing committed)

**Built**
- **S3.** `workbench-server/src/stream.ts`: `createFileStreamer({projectDir}).serve({path, range?, method?})` returns `{status, headers, body}`; `parseRange`; `readRange`, which `reader.read` now also reads with (contract and tests unchanged). Browser build: `GET|HEAD /files/<path>` in `transport-http.ts` (token in the query or Bearer; on when `projectDir` is passed, `http-entry.ts` does). Electron: `main/main.ts` registers the privileged `kq-file` scheme before ready and `protocol.handle("kq-file")` serves `kq-file://project/<path>` of the open project through the same streamer (lazy import of `@kinquiria/workbench-server`). CSP of `renderer/index.html`: `worker-src 'self'`, `kq-file:` in `img-src`, `media-src` and `connect-src`; recorded in ADR-0060 Implementation. There is no `files.stream` RPC method (decision recorded in the ADR).
- **S5.** `packages/formats/src/associations.ts` (`compileGlob`, `chooseViewer`, `DEFAULT_VIEWERS`, `viewerFormat`); `workbench-server/src/viewers.ts` (`readViewerSettings`, `createViewerSettings().set` = `project.viewers.set`); `files.read2` gains `viewer`, `viewerFrom`, `problems`; `manuscript.build` takes an optional `path` (default: `locations.manuscript`). `project.yaml` is edited by replacing the text of the `viewers` key only (the server has no YAML dependency and the lockfile may not change), verified by parsing the candidate in a scratch folder first.
- ADR-0060 Open item 2 now records the owner's decision: viewer contributions are a second section under the tree (as the Outline of `files-manuscript.html`).

**RED then GREEN**
- RED (S5 pure): `tsc -p packages/formats` failed with `TS2305 … has no exported member 'chooseViewer'` (and `compileGlob`, `Association`, `DEFAULT_VIEWERS`, `viewerFormat`) before `associations.ts` existed. RED (S3): `tsc --build` failed with `TS2307 Cannot find module './stream.js'` and `TS2353 'projectDir' does not exist in type 'HttpOptions'`. RED (S5 server): the tests were written before `viewers.ts`; I did not run a separate failing compile for them.
- A first GREEN run of `stream.test.ts` had two real failures, both fixed: a test of mine asserted no body on 416 (the answer has a short text), and `new URL` folded `%2e%2e` before the route saw it, so the route now reads the raw request path (an encoded `..` is `400`, not `404`).
- GREEN: `node --test packages/formats/dist/*.test.js`: 44 pass, 0 fail (9 new). Server: see the figures in the report; `stream.test.ts` 11 pass, `viewers.test.ts` and the new `documents.test.ts` tests pass.
- Evidence lines covered: range reads (open ended, suffix, clamped end), 416 (malformed, several ranges, past the end, empty file), confinement (`..`, encoded `..`, absolute, NUL, malformed escape, outside path, symlink file, symlinked folder, symlink inside a real folder, `.git`, a folder, a missing file, a path through a file), MIME by format, `nosniff`, token (query, Bearer, wrong, missing), HEAD and 405; associations precedence, broken glob reported by `files.read2` and by `chooseViewer` and not thrown, a `project.yaml` that does not parse still lets a read through, `project.yaml` byte for byte outside `viewers` (comments, CRLF, quoting, unknown keys, keys after it, a missing final newline), `locations.manuscript` (the file, `..`, absolute, empty, a missing file, `manuscript.build` with and without a path).

**Decisions (also in ADR-0060)**
- The stream refuses `.git` (reads of `files.read2` do not); a `..` segment is `400` even when it would stay inside.
- A new association goes to the front of the list; the same glob changes in place; an empty list removes the key; comments inside the old `viewers` block are not kept.
- A glob with no `/` matches the file name at any depth.

**Open**
- Electron's `kq-file` handler and the new CSP were type-checked but not run in a live Electron window (no U6 consumer yet). `protocol.handle` and `registerSchemesAsPrivileged` need a first real load, in U6.
- `main.ts` imports `@kinquiria/workbench-server` (the whole package, lazily). A `./stream` subpath export in `packages/workbench-server/package.json` would be lighter; `package.json` was outside this unit's edit surface.
- `tests/ui/src/app.spec.ts` asserts the CSP by substring; it was not run.
- The machine was heavily loaded (load average above 17): the server test files that start a server take 10 to 40 s each, so the default `--test-timeout` of a short run fails them; run with a long timeout.
- `project.viewers.set` writes through `documents.commit`, so a hand edit of `project.yaml` between its read and write comes back as `conflict`.

### U1 (2026-11-25, Monaco and the text viewer; nothing committed)

**Dependency.** `monaco-editor@0.58.0`, licence MIT (package.json of the package), the one sanctioned network install; no other dependency. `pnpm-lock.yaml` +37 lines, 0 removed; `packages/workbench-app/package.json` +1 line.

**Built**
- `ui/TextEditor.tsx`: the only importer of Monaco (`monaco-editor/editor/editor.api` plus a hand-picked list of editing features: find, clipboard, comments, multicursor, lines, word ops, bracket match, go to line; no JSON/CSS/HTML/TS language service). One model per path; Ctrl/Cmd+S is a command of the editor that calls the host's save; theme `kinquiria` is defined from the design tokens of the theme on screen and redefined when `data-theme` changes. Only Monaco's own worker (`editor.worker?worker`) is bundled by Vite and served from the app origin.
- `renderer/languages/`: `index.ts` (registry, `languageOf(path)`), `latex.ts` (Monarch tokenizer: comments, commands, `\begin`/`\end`, cite/ref, sections, inline, display and bracket maths; `%` line comment), `json.ts` (Monarch only); Markdown and Python load Monaco's own definitions lazily. Plain text is the fallback.
- Text viewer edits the shared `DocumentHandle` buffer (`setText`, `save`). Host chrome from the mockup: Save button with `Ctrl+S` (draws `aria-disabled` with the reason above the limit), dot on the tab in place of the close mark while dirty, size / lines / UTF-8 / EOL under the title, status bar `Ln, Col`, `Read-only`, encoding, language, EOL, the existing `ConflictCard`, and the read-only notice. `HostApi.publishSelection` is added (the first piece of ADR-0060 §4's `HostApi` the open note named); `Contributions.save` and `StatusItem.icon` are added.
- The edit limit is the host's read size: `OFFERED_BYTES` is now 2 MiB (was 512 KiB). `DocumentStore.save()` writes nothing for a clean buffer.
- `files-text.css` of the mockups is imported by `app.css` after `files.css`; `styles/files.css` adds only what Monaco and the app's own `.notice` need (editor fills `.ed-scroll`, notice margins and radius, current line between two rules, the rule and gap above the editor in every state).

**CSP (owner-approved through the orchestrator, recorded in ADR-0060).** `style-src` is now `'self' 'unsafe-inline'`, nothing else changed; `tests/ui/src/app.spec.ts` asserts each directive. Measured before: 2 `style-src-elem` and about 15 `style-src-attr` violations, and the theme not applied.

**Size.** Main chunk `index-*.js`: 171 647 B (gzip 45 291) before, 173 920 B (gzip about 46 200) after: +2.3 kB, the host chrome (Save, dot, caret item, languages registry), not Monaco. Monaco is its own lazy chunk `monaco-*.js` 3 094 kB (gzip 790 kB) plus `monaco-*.css` and `editor.worker-*.js`, loaded when a text file is first opened. Splitting it with `maxSize` was tried and breaks it at run time (`t is not a constructor`), so it stays one chunk: `vite.config.ts` raises `chunkSizeWarningLimit` to 3300 and `test/vite-build.test.ts` gives `monaco-*.js` its own budget; every other chunk keeps 500 kB.

**RED then GREEN.** RED: `languages.test.ts` failed with `ERR_MODULE_NOT_FOUND`, `text-viewer-chrome.test.ts` and the two new `document-store` tests failed on assertions before the code existed; `files-text.spec.ts` (written first) timed out waiting for the editor. GREEN: `node --test` in workbench-app 550 pass, 0 fail; `tsc --build` clean; biome clean on the touched files (the existing warning in `CsvViewer.tsx` is not mine); playwright `files-text.spec.ts` 6 x 2 themes pass; `files.spec.ts`, `files.contract.spec.ts`, `app.spec.ts` pass (52 tests with files-text); `parity.spec.ts` for `files`, `files text`, `files text edit`, `files text too-large` pass in light and dark; the aria baselines of the existing files screens are unchanged and pass.

**Changed tests.** `files.spec.ts` "a long text file shows the truncation note" is replaced by "a text up to the 2 MB edit limit opens editable; above it, read-only with the reason": a 600 kB file is now editable, and the old "The end of this file is not shown" note is not in the mockup (rule 1: not invented), so it is gone.

**Parity.** Three pairs registered (`files text` = #conflict, `files text edit` = #edit, `files text too-large` = #too-large) with seeds in `files-parity.ts`; allowlist rows: the two splitters (identity.md), the collapsed-dock rail's DOM order (ADR-0062, as Notebooks), and for #too-large the missing `LF` status item (new ADR-0060 heading "U1, what a text above the edit limit cannot say").

**Screenshots looked at (app vs mockup, light and dark, three states; `/tmp/u1-shots`).** Remaining visible differences:
1. Data only: project name, tree contents (the fixture project has other folders), file size (673 B vs 0.9 kB; 3.3 MB vs 3.4 MB), caret column (46 vs 38), counts in the status bar and legend (the app's fixture), "0 running" vs "2 running", no notification badge, "Sandbox: not reported" and "No kernel / No environment" (existing, as in `files`).
2. Monaco shows the empty last line of a file that ends in a newline ("20" under 19 lines); the mockup draws 19.
3. The current-line band starts at the text, 8 px right of where the mockup's starts (Monaco cannot start it in the gutter); the caret is only drawn while the editor has focus.
4. Tab widths: the app's tabs are about 7 px wider than the mockup's (the `coupons.csv` tab, whose markup is unchanged).
5. The mockup's collapsed dock rail sits in the middle of a 380 px empty column (its `.workbench` lacks the `has-rail` class its own CSS needs), so its editor column is narrower; the app's rail is at the right edge as in Notebooks. Needs an owner decision (mockup defect), not changed.
6. #too-large: no "41 872 lines" under the title and no `LF` in the status bar (ADR-0060 U1 heading); the body shows the first 512 kB of the file (the old `files.read`), the notice's "search and copy" is as the mockup says.

**Not done / open**
- The tree does not show a modified dot for a dirty buffer: the mockup's tree has none (only the tab), so only the tab shows it.
- A dirty tab has no close mark (as the mockup): closing it is by Delete or Ctrl+W, and drops the unsaved text without asking. A confirmation needs a mockup page.
- Not run: real Electron window (no binary in this environment; `startup-parity.ts` fails there for that reason); Monaco under Electron's `file://` page is untested. `parity manuscript` and `parity map` fail waiting for a tree named "Project files" that the Manuscript and Map views do not render (their helpers are stale; not touched by this unit; not run on a clean checkout, an offline install of a second worktree failed). `mockups.spec.ts` fails for `environments*`, `notebook-*`, `agent-dock-grounded` and `files-manuscript` aria baselines (mockup files, not touched); its first run wrote new baselines for them, which I removed, keeping `files-text-html.aria.yml` for the new screen.
- Q1 (does Monaco replace CodeMirror in notebook cells) is still open; this unit does not touch notebook cells.

### U2, U8 (2026-11-25, manuscript viewer inside Files, Manuscript route retired; nothing committed)

**Built**
- `viewers/manuscript/` (one component per piece): `ManuscriptViewer` over `ui/TextEditor` with the LaTeX language, `Outline`, `Proposals` and `DecideDialog` (moved with `git mv` from `views/manuscript`), `PdfPane` (was `BuildPane`), `BuildPanel`, `Comments`, `Toolbar`, `CitePopup`, `citations.ts`, `hooks.ts`. Registry entry `manuscript` (format `latex`, priority 10); the host passes `read.viewer` to `viewerFor`.
- Host slots through `HostApi.contribute(LiveContributions)`: side-panel sections (Outline as a second section under the tree), head toolbar (Code/Visual with Visual unavailable and its reason, Build), dock tabs (Build, Proposals, Comments, then Agent), status items (build state, agent proposals pending, grammar unavailable; Ln/Col, encoding, LaTeX, EOL from the host). Deviation recorded in ADR-0060 (React nodes for built-in viewers).
- Citation completion after `\cite{` (and the other cite commands) from `library.sources`, drawn as `#complete`; the key shown is derived (`surname+year`, the server states none).
- `ui/TextEditor` gains `handle`, `onKey`, `wrap`; the theme takes `--syn-*` tokens via browser-resolved colours; LaTeX tokenizer marks environment names.
- Server: `manuscript.list` gains optional `main` (`locations.manuscript` when it is a file).
- U8: the *Manuscripts* activity-bar entry is gone (owner S8 over the mockup rail; ADR-0060 Implementation names it); `#/manuscript` hands `main` (else the first `.tex`) to Files through `goFile`/`takePendingFile`. Removed `views/manuscript/{ManuscriptShell,Editor,OpenTabs,SidePanel,DockTabs,latex,types,useManuscript}`.
- Parity: `manuscript` pair replaced by `files manuscript` (+ `complete`, `comments`, `build`, `agent`); allowlist rows against the new ADR heading (named elements), and one *Manuscripts* link row per other pair (30).

**Aria baselines regenerated, and why:** `manuscript-editor` and `manuscript-conflict` (light and dark): new layout (Files host, Outline section, dock tabs). 48 other app baselines: only the *Manuscripts* link line removed (retired entry). No `-html` (mockup) baseline touched.

**RED then GREEN:** RED: `manuscript-citations.test.ts` failed `ERR_MODULE_NOT_FOUND` before `citations.ts`; `route.test.ts` failed on the missing `mainManuscript`; the server test for `main` failed (`undefined`); the 7 manuscript specs failed at the start (Files layout). GREEN: tsc clean; app `node --test` 562 pass; server manuscript/viewers/contract 38 pass; playwright `src/manuscript* src/files* src/app.spec.ts` 89 pass (both themes); parity: all pairs pass in both themes except `map`, `vocabulary-map` (2 min timeouts, not touched; map was failing before) and `startup-parity`. Biome clean on touched files.

**Screenshots looked at (`/tmp/t6shots`, 5 states x 2 themes). Remaining visible differences (data or listed in the ADR):** project name and tree contents (fixture folders); the tabs `results.tex`/`refs.bib` come in open order, base names, close mark on non-dirty tabs; head title `manuscript/main.tex`; Save enabled; Editing pressed, no Suggesting; no gutter comment markers, no `Make review comment`, no claim chip or val-pill, no squiggle, no tracked-change/agent diff in the source; PDF pane has no page (no TeX toolchain), no "page 1 of 9", the chip is unavailable; Proposals shows the fixture's one proposal without the human card, Evidence row says unavailable; Comments tab is one unavailable notice; status bar build item reads "no build yet", no "kernel idle/env"; cite list rows are the fixture's libraries and sit under the caret line, as the mockup; the source scroll position differs (mockup starts at line 7).

**Open:** *Save* enabled when clean (mockup: unavailable); tab labels as paths; Visual/Suggesting/comments/Evidence need server methods; Electron window not run; `map`, `vocabulary-map`, `startup` parity not fixed.
