# ADR-0013 — A desktop workbench: Electron shell, the Pi SDK in a utility process, LaTeX manuscripts with a sidecar review layer, managed toolchains in a sandbox

**Date:** 2026-10-25
**Status:** Accepted, superseded in part (2026-12-08 audit). Decisions 1–3, 13, 14, 17–21 implemented; 5 superseded in part by ADR-0060 (Monaco); 6 by ADR-0068 (kqvalue); 9 in part by ADR-0038 and ADR-0040; 10 in part by ADR-0044, ADR-0064, ADR-0061; 11 in part by ADR-0060 and ADR-0032; 12 by ADR-0061 (pixi); 4, 7, 8, 15, 16 partly built; 22–28 not audited.
**Implementation (2026-10-25, before the shell):** The pieces below the UI exist, tested without a UI and mostly with fakes; no Electron shell, React view or workbench server exists yet. Built: decision 2's `pi-driver` (`packages/driver`, #185, over a real SDK session with a loopback provider, no live model); decision 4's agent writes as revision-bound proposals (#184); decision 13's fail-closed sandbox with per-run grants (`compute.execute`, #187, real sandbox test on Linux); decision 17's code session with a read-only grounding pack (#186). Decisions 5–12 and 14–16 (editor, review sidecar, notes system, viewers, toolchains, settings, notifications, visualization) are not built.
**Implementation (2026-10-26):** the workbench runs as an Electron app with a React renderer, a server in a utility process and seven views (Library, Discover, Files, Agent, Manuscripts, Maps, Notebooks), tested offline with a scripted agent. It is unpackaged, and it has not run against a live model, a network, a toolchain or a real kernel. Per decision, with the packages that hold it:
- **1, Electron shell.** Built in `packages/workbench-app`: `src/main/main.ts`, a sandboxed CommonJS preload and a React 19.3.1 renderer built with Vite 8.3.5 (chosen by the maintainer, 2026-10-25). Main also answers two native dialogs (folder, file) through the same two-function preload. Not built: menus, updates, a packaged app.
- **2, Server and driver.** Built in `packages/workbench-server`: the typed protocol, the `MessagePort` transport, the utility-process entry and a loopback HTTP+SSE transport with a per-launch token (instead of a WebSocket, see the spike notes). `pi-driver` is `packages/driver` (#185). The server reaches an agent only through an injected driver, and only the scripted one is wired. Not built: the Pi SDK inside the server, language servers, LaTeX builds, notebook kernels.
- **3, UI talks to the orchestrator.** Built: the Agent view (`views/agent/`) and the `agent.*` methods over an injected driver, with the trace, dialog cards and a session list. Not built: a real SDK session, pi-subagents running behind it, key entry.
- **4, Agent writes are proposals.** Built: revision-bound proposals (#184) and, for manuscripts, `manuscript.proposals` and `manuscript.decide`, which accept only with a person's confirmation. Not built: `workbench-tools`, and proposals for maps and notes.
- **5, LaTeX and CodeMirror.** Built: CodeMirror 6 with the MIT `stex` mode, a LaTeX outline parser (`latex-outline.ts`), and save against a base revision with a conflict card. Built 2026-12-25: SyncTeX both ways, read by the server itself (`synctex.ts`, `manuscript.sync.forward|inverse`; "Show in the PDF", and Ctrl with a press on the PDF). Not built: texlab, LTeX+, the native context menu, a real build (the build answers that no TeX toolchain is present).
- **6, Ledger values as macros.** Designed, not built.
- **7, Review sidecar.** Partly built: agent proposals appear as cards in a Review dock. Designed, not built: comments, threads, tracked changes, claim bindings, ghost widgets in the editor.
- **8, Notes and maps.** Built: JSON Canvas 1.0 files with a strict validator that keeps unknown keys (`json-canvas.ts`), `map.*` methods with note embeds and wikilinks resolved, and the Map view. Designed, not built: the derived note index, anchored notes, the Engram bridge, claim lookup for `[[C-004]]` (shown as unchecked), the Notes list, node kinds beyond text, file, link and group.
- **9, Bibliography.** Built: the Library view over `packages/library`, `discover.parse` with per-provider formatting, offline search that sends nothing, and `library.importFile` for BibTeX, RIS and CSL-JSON. Built on 2026-10-26 (literature search, Discover): runs, works, judgments and expansions kept as plain JSON files under `.workbench/discover/` by `packages/harness/src/discover-store.ts`, shared by the app and the agent's `discover_*` tools; the three modes of `discover.html` (ask the agent, from sources with citation expansion through OpenAlex, build the query from concepts), per-row import and skip, a person's judgment kept beside the agent's proposal, saved searches, and the dock with the Result, Agent, Review and Claim panels. Not built: co-authorship and co-occurrence views, figure export, re-assessing a result with its abstract, the agent screening expansion candidates, a control to save a search (the mockup has none). The Vocabulary views (Keywords, Review queue, Taxonomy, Vocabulary map) are built, each its own row and route in the side panel's Vocabulary section (decision 25, amended 2026-10-31); the earlier note that they were drawn unavailable is out of date.
- **10, Notebooks.** Built in the server only: an nbformat 4 validator that keeps unknown keys, `notebook.*` methods, runs through an injected kernel, and no kernel by default. The Notebook view (`packages/workbench-app/src/renderer/views/notebook`) edits cells with CodeMirror, shows `text/plain`, `image/png` and errors, never renders `text/html` as HTML, and says *No kernel* with the reason; runs are tested only with a fake kernel. Not built: `jupyter_server`, kernels, keeping an output as an Artifact.
- **11, Viewers.** Built: the Files view with the tree, git markers and text, CSV (column summaries with denominators) and image viewers. Not built: a PDF viewer (the server returns a PDF's size and hash only), the plugin manifest, domain viewers.
- **12, Toolchains.** Not built.
- **13, Sandbox.** Built below the UI: `compute.execute` with per-run grants (real sandbox test on Linux). Nothing in the server starts a process: the build and notebook methods are tested with every `child_process` spawner stubbed and counted at zero.
- **14, Settings.** Not built. Mockups only.
- **15, Visualization.** Built: xyflow 12.12.0 (MIT) for the editable canvas, with its stylesheet used unchanged. Not built: the shared visualization layer, Cytoscape.js in the app, ECharts, three.js, Kepler.gl. The mockups `vocabulary-map.html` (named `keyword-map.html` until 2026-10-31) and `notes.html` already draw their graphs through `graph-view.js`, over Cytoscape.
- **16, Background work.** Partly built: `tasks.list` and `task.updated` carry folder-import tasks, with cancel and resume in the Library view. Not built: notifications, other kinds of task.
- **17, One agent, two kinds of session.** Built: research and code sessions in the Agent view, and a server that maps internal agent names to plain work labels. A test scans text, labels, responses and events for internal names. Not built: the repository step of a code session.
- **18 and 19, Named libraries and folder import.** Built: the switcher, manager, editable resolution path, and a folder import with progress, cancel, resume and the per-file review (#190, #191). Not built: choosing a candidate for an ambiguous file, reordering by drag. The Same work view and copying between libraries were removed by the maintainer: the reference shown is the one from the first library declared in the project.
- **20, No model, no network.** Built and tested: every view works with no driver, and the Agent view says it is unavailable and why. Search says it is offline and sends nothing. Tests run with an empty environment and their own credentials file.
- **21, Model routing and providers.** Designed, not built: the mockups `settings-models.html` and `settings-providers.html` pass axe, aria and the static checks, and no code reads or writes them.
- **Test state at the Map view commit:** `node --test` in `packages/workbench-server` passed 199 tests, `workbench-app` 20 node tests, and Playwright 261 passed and 5 skipped (the Electron launches in the dark theme). The 22 failures in that run are all in `mockups.spec.ts`, the old static-mockup specs, and are axe and CSS findings in the mockup HTML. ADR-0015 describes the test layers.
- **Pinned versions:** Electron 45.0.0, React and react-dom 19.3.1, Vite 8.3.5, `@xyflow/react` 12.12.0, five CodeMirror 6 packages. All MIT, checked in the registry; transitive licences are listed in the task notes and not audited.
- **Product name:** comes from one constant (`src/renderer/product.ts`), because it is undecided.
**Supersedes:** —
**Related:** [visual identity and layout](../design/identity.md); [ARCHITECTURE.md](../../ARCHITECTURE.md); [ADR-0002](0002-recoverable-portable-ledger.md), [ADR-0006](0006-structural-locators.md), [ADR-0011](0011-authors-institutions-and-keywords.md), [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md)

## Context

The harness has no user interface beyond a Pi terminal session. The maintainer wants a desktop workbench for any science, not only engineering, with at least these views: talk to the agent, a LaTeX editor with a compiled side view and Office-style review tools, a mind map, a file browser, bibliography management and bibliometrics, and a data-analysis notebook. The references named were OpenScience, Obsidian, Claude Science, VS Code for LaTeX and Overleaf.

The forces, the load-bearing ones first:

- **Pi can be driven two ways.**
  - RPC: `--mode rpc`, JSONL over stdin/stdout with no port. Extension dialogs arrive as `extension_ui_request` and are answered with `extension_ui_response` (Pi `docs/rpc.md:48`).
  - SDK: a session created in-process.
    - Inline extension factories are passed through `DefaultResourceLoader` (`docs/sdk.md`, "Configuring a session").
    - Dialogs go to a host-supplied `ExtensionUIContext` passed to `bindExtensions` (`dist/core/agent-session.d.ts:167`).
    - SDK sessions do not load the CLI's built-in `codemode`, `tool_search` or MCP extensions unless they are added.
- **Everything we own is TypeScript on Node.** Ledger, library, writing, discovery and harness are Node packages, and Pi needs Node. A shell whose backend is not Node still has to ship Node.
- **Agent execution needs a boundary.** Pi's `bash` tool runs unsandboxed. The design requires grants (files, network, credentials, compute, cost) that the host enforces and that `bash` cannot bypass. The dev container gives some isolation today, but it is not a production runtime and is not available on every user machine.
- **Scientists need Python, R, Julia and TeX** installed without root, on Linux, macOS and Windows.
- **The manuscript is a projection of the ledger.** `packages/writing` implements that over Markdown and Pandoc (`build.ts`). The maintainer wants LaTeX as the canonical manuscript format and Markdown only for notes.
- **A standing rule of the project: no dependency is forked, vendored or patched.**

What the comparable products do, as checked on 2026-10-25:

- **OpenScience** (Apache-2.0): an Electron shell starts the packaged runtime on a random loopback port and opens the same web workspace in a native window, never exposing Node APIs to the page (its `ARCHITECTURE.md:106`).
- **pi-gui** (MIT, Electron): the renderer talks only to a typed preload/IPC surface. Electron main supervises sessions through `packages/pi-sdk-driver`, a thin adapter over the Pi SDK in the same process; it does not use RPC. Access to private Pi APIs is isolated in explicit compatibility seams (`packages/pi-sdk-driver/src/compat`). Pi extensions can declare desktop views, mounted in an opaque-origin iframe with one message port and a CSP that denies network, workers and nested frames; the Pi extension stays the owner of the domain state (its `docs/architecture.md`). Its extension-view helper is private, not an npm release.
- **pi-agent-desktop** (MIT, Tauri): bundles a Next.js server, a Node runtime and the Pi SDK, embedded in-process (`lib/rpc-manager.ts` calls `createAgentSessionServices`/`createAgentSessionFromServices`). On Linux it requires WebKitGTK 4.1, and it binds to `127.0.0.1` unless a LAN mode with a password is chosen.
- **Claude Science** (beta): on first launch it creates read-only micromamba environments in `~/.claude-science` (Python and R starters, then task environments from conda-forge, bioconda, PyPI, CRAN and Bioconductor), has no root or system package manager, and builds from source with conda-forge compilers. On Linux its sandbox needs bubblewrap and socat, and it refuses to start rather than run code unsandboxed ([tools and environments](https://claude.com/docs/claude-science/tools-and-environments), [remote Linux server](https://claude.com/docs/claude-science/run-on-remote-linux-server)).

## Decision

### Process architecture

1. **Electron is the shell, and it stays thin.** The main process owns windows, menus, file dialogs and updates. Renderers run with context isolation and the renderer sandbox, and get no Node API. The UI is a web application written in **React** (decided 2026-10-25). Electron does not require React. React was chosen because pi-gui, the closest reference, uses it, because xyflow (React Flow) is the most mature node editor for canvases, and because Kepler.gl (decision 15) requires it. Kepler.gl 3.3 requires React 19.
2. **A workbench server owns everything else, in an Electron utility process.**
   - `workbench-server` runs as an Electron `utilityProcess`, so a crash or a long computation in it never freezes or kills the window.
   - It hosts the Pi SDK in-process, imports the ledger, library and writing packages directly, runs language servers, LaTeX builds and notebook kernels, and watches the project's files.
   - Main hands the renderer and the server the two ends of a `MessagePort`. No TCP port is opened, so there is nothing for another local process to reach.
   - A browser mode would later add a WebSocket on `127.0.0.1` with a per-launch token, as a second transport over the same messages. Serving the harness to remote clients stays deferred.
   - **Pi sits behind our own driver.** `pi-driver` is a thin adapter over the SDK, following pi-gui's `pi-sdk-driver`: create, prompt, steer, abort and dispose a session, receive events, and answer dialogs. The rest of the server calls the driver, never the SDK. Any access to private Pi APIs is isolated in named compatibility seams, so a Pi change fails in one place. If the SDK coupling proves too costly, the driver can be reimplemented over RPC without touching its callers.
3. **The UI talks to the orchestrator only (ADR-0012).** The agent view renders the session's event stream as a trace: turns, tool calls, subagents and handoffs. The driver supplies an `ExtensionUIContext` that forwards each dialog to the UI and its answer back. That covers the existing human-confirmation rule (promoting a draft, retracting a source, binding a concept, accepting a candidate) and key entry, which is typed by a person and never passed as a tool argument.
4. **The agent acts on the other views through tools, and its writes are proposals.** `workbench-tools` is an inline extension factory that the driver passes to every session it creates. Its tools call the server's own objects directly, with no back channel: read the open file and the selection, open a view, propose a manuscript change, add a node to a map, propose a note, run a notebook cell. The agent sees UI state only through these tools. Every agent change to a manuscript, a map or a note arrives as a pending proposal that a person accepts or rejects. Running a cell or a build goes through the compute grants.

### Read-only bibliometrics RPC

The approved dashboard's data layer is additive. React integration and visual/parity acceptance
remained to be done; these methods do not change existing views or navigation.

| Method | Params | Result |
|---|---|---|
| `library.bibliometrics` | Required `libraryId`; optional selection fields below | `libraryId`, `invalidRecords`, selected-work/period/author/authorship/venue KPIs, `undatedExcluded`, real-library `choices`, year/kind/venue/author/institution/country/keyword tables, provider citation ranking/distribution/date range and work-level `coverage`. `rankingLimit` is 100; table coverage is untruncated. Citation rows carry `qualifiedRef`, actual `asOf` and descriptor id. |
| `library.bibliometrics.works` | Same selection; optional paired `dimension` + `key`, `offset` (default 0), `limit` (default 100, maximum 500) | Stable source-id page: `total`, `offset`, `limit`, nullable `nextOffset`, and actual work rows with qualified refs, year when known, kind, declared venues, author ids, institution/country keys, keyword normal forms, collection ids, version/authorship/reference counts and chosen-provider citation assertion or `null`. Without a dimension this is selection-export data; with one it is ranking drill-down, never a cross-library search. |
| `library.network` | Same selection; required `kind`; optional applicable `entity`, `counting`, `minOccurrences`, `minLinkStrength`, `displayLimit` | `libraryId`, `invalidRecords`, full retained `network` (existing builder contract) and separately limited `visualization` with `omittedItems`/`omittedLinks`. Export the full `network`, not the visualization subset. Document node ids are local to `libraryId`. |

Selection fields are `collectionId`, `yearFrom`, `yearTo` (inclusive integers 0–9999), `workKind`
(`article`, `preprint`, `book`, `chapter`, `dataset`, `software`, `other`, `unknown`) and `provider`.
Provider changes snapshot data, not source membership. Choices come from the selected library,
not open tabs or synthetic constants. Unknown but well-formed collection/provider selections return
honest empty matches/missing snapshots. The summary's omitted provider is the first real available
provider id lexically; no snapshots means `null`. See [ADR-0011](0011-authors-institutions-and-keywords.md#read-only-dashboard-data-contract)
for units, multi-container coverage and mixed snapshot dates.

Drill dimensions: `venue`, `author`, `institution`, `country`, `keyword`, `kind`; use the exact row
`key`, not its display label. For example:

```json
{"method":"library.bibliometrics.works","params":{"libraryId":"thesis","yearFrom":2019,"dimension":"author","key":"P-0001","limit":100}}
```

Network kinds: `coauthorship`, `keyword-cooccurrence`, `citation`, `cocitation`,
`bibliographic-coupling`. Coauthorship entities are `author` (default), `organisation`, `country`;
citation-family entities are `document` (default), `source` (declared container), `author`.
Keyword co-occurrence always uses metadata normal forms and accepts no entity override.
Counting defaults to `full` or accepts `fractional`. Thresholds default to 0 and are finite
non-negative numbers up to 1,000,000. Display limit defaults to 20, integer 1–200.

All three methods are read-only, work offline, accept no renderer root/path, and validate strict
params before invoking the existing confined `find`/`open` boundary. Malformed options, ids,
reversed years or inapplicable entities return `invalid_params`; unknown libraries return
`not_found` (`unknown library: {id}`), unavailable ones `rejected` (`the library is not available`).
Read-only library policies do not forbid reads. Direct library-service calls apply the same
validation. No library/config writes, change events, imports, provider requests or counter increments
are performed. Existing methods retain their prior scope and semantics.

Interactive capacity limits are explicit rejections, never silent sample truncation: libraries above
50,000 sources / 250,000 versions / 1,000,000 authorships or edges, network selections above 1,000
works, or serialized results above 8 MiB. For size rejection, narrow selection/page size. A work page
can be requested up to offset 1,000,000. Ranking keys are bounded to 2,000 printable characters;
library ids follow the existing lowercase 63-character grammar, provider ids are bounded to 100
printable characters without surrounding whitespace (their text is never a path), and collection ids
use internal record-id syntax. These are
interactive guards, not a new storage constraint or background network-computation service.

### Writing

5. **LaTeX is the canonical manuscript format, and Markdown is for notes.**
   - Editor: CodeMirror 6 (MIT), the same editor Overleaf has used since 2023.
     - **Overleaf's LaTeX support is not reused.** Its Lezer LaTeX grammar and editor features live in the Overleaf repository under AGPL-3.0. The package derived from that grammar, `codemirror-lang-latex`, is AGPL-3.0-or-later from its current releases on. Shipping either inside the installer would put the whole app under AGPL.
     - **What is used instead:** highlighting starts from the MIT `stex` mode in `@codemirror/legacy-modes`. Structure (outline, `\ref`/`\cite` completion, labels) comes from the texlab language server, which runs as a separate process. A LaTeX Lezer grammar of our own, under MIT, is the path if the legacy mode falls short.
     - **A context menu, not a floating toolbar.** This is a desktop app, so a right-click opens a native Electron context menu (`Menu.popup`), with the platform's look, keyboard handling and accessibility. Its items depend on what is under the cursor:
       - **Always:** Cut, Copy, Paste, Paste as plain text, Select all, Toggle `%` comment.
       - **On a selection:**
         - *Format* (`\textbf`, `\emph`, `\texttt`, inline and display math);
         - *Review* (Comment, Note, Suggest edit);
         - *Research* (Link to claim…, Find evidence in library, Ask the agent ▸ Rewrite more clearly / Check against sources / Explain / Other…);
         - *Show in PDF*.
       - **On a grammar or spelling finding:** LTeX+'s suggestions first, then Add to dictionary and Ignore this rule.
       - **On a `\cite` key:** Open reference, Open PDF, Claims citing it.
       - **On a `\ref` or `\label`:** Go to definition, Find references, Rename label.
       - **On a `\gsval`:** Show claim, Where this value comes from, Refresh from the ledger.
       - **Anywhere, *Insert*:**
         - citation from the library;
         - reference to a label;
         - value from the ledger;
         - figure from an artifact;
         - table from a run.

       Agent items keep the indigo marker where the platform menu allows an icon.
     - **What makes it more than Overleaf:**
       - citations, values, figures and tables are inserted from the library and ledger, never typed by hand;
       - claims, values and evidence are shown inline;
       - tracked changes and comments sit in a side panel;
       - grammar runs offline;
       - the agent's edits arrive as proposals in the same review flow as a coauthor's.
   - Build: latexmk over TeX Live, or Tectonic for light installs.
   - Preview: pdf.js, with SyncTeX for jumping between source and PDF.
   - Grammar and spelling: LTeX+ (`ltex-ls-plus`, LanguageTool, offline, MPL-2.0) as a language server.
   - Structure (completion of `\ref`/`\cite`, labels, outline): texlab, GPL-3.0-or-later and published on conda-forge. It is installed into a managed environment (decision 12) and run as a separate language-server process. It is never linked and never shipped inside the installer, so its license does not reach our code and we do not redistribute it.
6. **Ledger values enter LaTeX as generated macros.** The build writes `refs.bib` (as today) and a generated `gs-values.tex` defining one macro per cited value, for example `\gsval{C-004/mean}`. This replaces the `{{value:…}}` placeholders of the first design for LaTeX. The source compiles for a coauthor without the app as long as the generated files travel with it. Pandoc is no longer on the manuscript path and is never bundled. It stays optional for DOCX export, installed into a managed environment on request.
7. **Review lives in a sidecar, and the `.tex` stays clean.** Comments, threads, tracked changes and claim bindings are stored next to the source, as JSON records with an append-only history (ADR-0002). Tracked changes cover both a person's edits in suggestion mode and every agent proposal. The file on disk is always what the editor holds; review state is drawn over it:
   - a person's insertion in suggestion mode is in the file and marked, so rejecting it removes the text;
   - a person's deletion is removed from the file and shown as a struck-through widget, so rejecting it restores the text;
   - an agent proposal is not in the file until a person accepts it (decision 4). It is shown as an indigo ghost widget with Accept and Reject. Each item is anchored with W3C `TextQuoteSelector` plus `TextPositionSelector` (ADR-0006). Re-anchoring happens in three steps:
   1. An edit made inside the app maps the anchors through the editor's own change set, exactly.
   2. An edit made outside the app is detected by the content hash recorded at the last sync. The anchors are mapped through a text diff from the last-synced snapshot, which the review store keeps, to the new content.
   3. If that fails, the quote with its prefix and suffix is searched for. An anchor that still cannot be placed is shown as orphaned, never silently dropped. The UI shows these items in a side panel, as Office does. Exporting them into LaTeX markup (for example the `changes` package) is a possible later export, not a storage format.

### Other views

8. **One notes system for the whole project, and maps built on it.**
   - **A note is a Markdown file** under `notes/`, with YAML front matter. Free notes, reading notes on a PDF, and notes on a claim, a reference, a notebook cell or a manuscript passage are all the same kind of object.
   - **Anchored notes.** A note can carry an `anchor`: the asset or entity it is about, plus an ADR-0006 selector (page, structural address, quoted text). A PDF highlight is an anchored note with an optional empty body, not a second annotation format. Anchors are re-placed like review anchors (decision 7).
   - **Links.** `[[wikilinks]]` connect notes to each other and, by id, to ledger and library entities (`[[C-004]]`, `[[ref:okonkwo2019]]`). A note never copies an entity's content.
   - **Available everywhere.**
     - The server keeps a derived index (full text, links, backlinks, anchors) that can be rebuilt from the files. The command palette, every view's "notes on this" list, maps and the agent read from it.
     - The agent gets tools to search and read notes. A note it writes or edits arrives as a proposal (decision 4), and it is marked as agent-written once accepted.
   - **A note is not knowledge.** Turning a note into a claim goes through the ledger's draft and promotion path with a person's confirmation. The note keeps a link to the claim it became.
   - **Engram is bridged, never the store.** gentle-pi keeps its own memory in Engram, a third-party Go binary with its own SQLite store in the user's home (`~/.engram/engram.db`). That is the code agent's working and procedural memory (how to do things, as opposed to what is known), not the project's notes. Notes stay in `notes/`, because they must outlive any tool. A bridge talks to Engram through its CLI or HTTP API, as a separate process behind an adapter:
     - **Engram to notes:** observations a person selects are imported as note proposals, with origin `engram:<id>`. A person accepts them, and importing again adds nothing new.
     - **Notes to Engram, opt-in:** a note or tag marked "share with code agents" is copied to Engram, keyed by the note's id and revision, so gentle-pi's own memory search finds it in code sessions. The copy is derived and refreshed on change, never read back as the note.
     - **Unavailability is visible:** if Engram is not installed or not running, the bridge reports it as unavailable, and nothing in the notes system depends on it. This answers the reason an earlier project had for dropping Engram: when it was missing, the agents worked without memory and nobody was told.
     - **Licence:** Engram's licence was not confirmed, because GitHub detects none in its repository. Process separation keeps it out of our distribution either way.
   - **Mind maps are JSON Canvas files.** A canvas node can embed a note, including an anchored one with its source strip and an "open in reader" link, or reference a ledger or library entity by id.
9. **Bibliography and bibliometrics are views over `packages/library`.** They show the reference tree, co-authorship, and keyword and concept co-occurrence, each with its denominator (ADR-0011). Edits from these views go through the same tools and confirmations as the agent's.
   - **Reference details.** Selecting a reference shows its metadata: authors with ORCID where known, venue, identifiers, abstract, keywords, full-text status with the asset hash, citation counts with source and date. It also shows the notes on it, and the claims, maps and manuscripts that use it. **Open PDF** opens the stored full text in the in-app reader.
   - **Keywords, concepts and themes come before authors.** Organising the literature by subject is the library's main use, and author relations are secondary. The library has a vocabulary area that follows ADR-0011 §1–4 and the literature-classification epic (#162):
     - **Keywords:**
       - keyword groups by normal form, with every label as printed and its sources;
       - declared and inferred keywords kept apart;
       - each group's bound concept and vocabulary origin, binding and splitting a concept by a person (#157), and the query expansion every search declares.
     - **Review queue:** pending equivalences and inferred keywords, each with its origin: controlled vocabulary, agent, deterministic candidate, or a model selection with its stability and abstention (#176). Only a person accepts, rejects or splits.
     - **Taxonomy:** themes with definition, includes and excludes, with the reserved `none` / `other` / `unclear` routes (#174). Theme assignments show their state: proposed, confirmed or overridden (#175). "Versioned" and "unstable" were removed by [ADR-0040](0040-taxonomy-has-no-versions-only-a-change-log.md): a taxonomy has a change log, not versions. The thematic view is grouped by theme, with denominators and a confirmed-only mode (#177).
     - **Discovery by asking the agent.** The research question is the entry point.
       - The agent shows each stage as it goes:
         1. it plans one or more typed queries;
         2. it runs them on the chosen providers, which is a `scout` task (ADR-0012);
         3. it screens each result's relevance with a one-line reason and the packet it saw (title only or with abstract);
         4. it returns the list.
       - The queries it ran are shown in the manual builder, so a person can read them, edit them and run them again. Nothing about the search is hidden in the conversation.
       - The agent's screening is a set of proposals. Importing stays a person's action.
     - **Discovery from imported sources** (ADR-0010 decisions 1 and 8). A person drops a `.bib`, RIS or CSL-JSON file, one or more PDFs, or a folder, or picks sources already in the library.
       - **Import report:** the import runs the shared path (normalize, enrich, resolve, admit). Its report says how many entries were admitted, matched existing sources, were degraded (metadata only, no full text) or are in conflict.
       - **Expansion:** from the accepted seeds, the person chooses the direction (references, citations or both), the depth and a request budget. The result is a list of pending candidates ranked by how many seeds cite them or are cited by them, with the frontier and the budget used recorded.
       - **Acceptance:** reaching a candidate is not relevance. The agent may screen the candidates as proposals, and only a person accepts. Accepted candidates can seed the next round.
     - **The three discovery modes share one results list and keep detail out of the way.** Each mode shows its one input and its primary action. Scope options, budgets, stage details and per-result reasons sit behind a disclosure, a popover or the row's detail pane, available on demand but not on screen by default. The always-visible summary is one line with the denominators.
     - **Discovery from the vocabulary:** a search is built from chosen keywords and concepts as an ADR-0008 typed query with its expansion declared. Each result's relevance to the research question is shown as `relevant` / `not_relevant` / `unclear`, separating a person's judgment from a model's proposal (#152, #178). Downloads and counts skip `not_relevant` sources and list them.
     - **Keyword maps.** A map can be generated from the vocabulary, with concepts as nodes linked by co-occurrence and the sources, notes, claims and manuscript passages where each concept appears. It is a derived view with its denominator, like bibliometrics. Saving it as a JSON Canvas makes an editable snapshot of the map as drawn (it no longer records a vocabulary version, [ADR-0040](0040-taxonomy-has-no-versions-only-a-change-log.md)). Editing the map never changes the vocabulary.

     Every model selection appears as a proposal. While the decision-model spike (#165) has not passed, the area works with deterministic normal forms, controlled vocabularies, TF-IDF candidates and agent proposals alone.
   - **Bibliometric maps replace VOSviewer inside the app, and can be exported to it** (#180 networks and export, #181 map views).
     - **Networks.** `packages/library` builds the networks VOSviewer builds, as derived views with denominators:
       - co-authorship by author, organisation and country;
       - keyword and concept co-occurrence;
       - citation, co-citation and bibliographic coupling, from the stored `CitationEdge`s;
       - term co-occurrence from titles and abstracts once abstracts are stored (#157).

       Each network offers full or fractional counting and a minimum threshold, and reports what it could not count.
     - **Layout and clustering.** The server computes them with `networkanalysis-ts` (MIT, the TypeScript port of CWTS's network analysis library by VOSviewer's author): VOS layout and Leiden clustering, with resolution and seed recorded, so a map can be reproduced. `GraphView` (Cytoscape, decision 15) draws the label and overlay (mean year, mean citations) views from the positions the server gives it; ECharts draws the density views.
       - **Measured 2026-10-27, synthetic random graphs, one run, this machine, default settings:** Leiden from `networkanalysis-ts` took 81 ms for 300 nodes, 177 ms for 1,500, 342 ms for 5,000 and 1.6 s for 20,000. The VOS layout (`GradientDescentVOSLayoutAlgorithm`, one random start) took 5.0 s for 300 nodes and 130 s for 1,500, so it runs on the server in the background and is cached by network, counting method, threshold and seed; it is not rerun on every control change. When a view gives no positions, `GraphView` lays the graph out itself with `fcose`.
       - **Changed 2026-12-24:** `networkanalysis-ts` is not used. Groups are found by our own Louvain code (`packages/library/src/network-groups.ts`), one implementation for these networks and for the graph of notes, with the seed and the method stated in the answer and in the export; `GraphView` lays the graph out. The library was last published in 2022, and its layout took 130 s for 1,500 nodes here. The cost: Louvain does not promise, as Leiden does, that each group is connected inside.
     - **Synonyms.** Concepts approved by a person replace VOSviewer's thesaurus file.
     - **Export to VOSviewer.** Every network can be exported in the VOSviewer JSON format, and as VOSviewer map and network files. Someone used to VOSviewer can open it in VOSviewer or VOSviewer Online and keep working there. The export carries the counting method, the thresholds and the denominator in its description.
     - **Not embedded.** The `vosviewer-online` React component (MIT) is not embedded, because it requires React 17 or 18, while the app uses React 19.
   - **Retrieval coverage is shown where results are used, not in a view of its own.** The ADR-0007 index is lexical, derived and rebuildable, so there is nothing to curate by hand. Coverage appears in three places:
     - the library shows whether each reference is searchable in full text, abstract only or not indexed;
     - the agent trace shows each retrieval's hits and any `degraded` reason or `no_evidence`;
     - settings show the index state, its coverage and a Rebuild action.

     A management view is reconsidered only when embeddings are added, which is ADR-0007's own trigger, because then there are models and reindexing to choose.
   - **Charts can be expanded to the whole main area and exported** as SVG, PNG, PDF or their data as CSV. The export includes the caption with the denominator and the source by default, so a figure never leaves the app without its *n*.
10. **Notebooks use the Jupyter protocol.** `jupyter_server` runs in a managed environment, with ipykernel, IRkernel and IJulia as kernels, and notebooks are stored as `.ipynb`. A cell output the user keeps becomes an Artifact produced by a `Run` (ADR-0016), with the environment's lockfile as its `env_digest`.
    - **Our own notebook view, with JupyterLab one click away.** Decided by the maintainer on 2026-10-26.
      - **Our view is the everyday interface.** The Notebook view follows `notebook.html`, runs cells through `jupyter_server`, and carries the agent features: explain or fix a cell, agent edits arriving as proposals (decision 4), and outputs kept as Artifacts.
      - **JupyterLab covers what our view does not.** *Open in JupyterLab* opens the same `.ipynb` in JupyterLab, served by the managed environment's `jupyter_server`. That covers rich outputs we do not render, ipywidgets and extensions.
      - *(Built 2026-12-24: `notebook.openLab`, `jupyterlab.ts`. Not observed yet: a run with a real JupyterLab.)*
      - **One agent only.** JupyterLab gets no agent of its own (decision 17), and no Jupyter AI extension is installed.
      - **The file on disk is the only truth.** An edit made in JupyterLab is seen as an outside change through the revision check, the same way as for any other editor.
      - **Distribution.** JupyterLab is BSD-3-Clause. It is installed into a managed environment (decision 12) and never shipped in the installer.
      - **Rejected:** embedding JupyterLab as *the* notebook view. Its look is not the mockup's, and putting AI inside it would add a second agent and duplicate proposals and Runs.
11. **Viewers are plugins by media type.** The core ships text, PDF, image, CSV and Markdown viewers. Domain viewers are separate packages registered by a manifest: meshes and fields (VTK), molecules, FITS, HDF5 and NetCDF. PDFs open inside the app, never in an external viewer by default. In the reader, a highlight becomes an ADR-0006 locator. That locator can be saved as an anchored note (decision 8), offered as evidence for a claim, or both.

### Libraries and import

18. **Several named libraries are visible and editable, and none is ever merged into another** (#191, [ADR-0009](0009-named-libraries-with-resolution-path.md)). The mockup is [`library-manager.html`](../design/mockups/library-manager.html).
    - **Switcher.** The Library side panel lists the project's resolution path in order, under **Libraries**. Each entry shows:
      - its name and source count;
      - its state as a status label with an icon and words: *Ready*, *Missing*, *Id mismatch* or *Unnamed*;
      - a lock when the path marks it read-only.

      A first entry, **All libraries in the path**, shows the cross-library read view. Choosing an entry filters the table. Libraries get no colour of their own, because colour is reserved for meaning (identity rule 1).
    - **Which library a source comes from.** The table has a **Library** column: a neutral chip with the library's name, and its id in the tooltip. The reference detail shows the qualified reference (`thesis:S-0012`) with a copy button. The same DOI in two libraries is two rows, as ADR-0009 requires.
    - **Manager.** *Manage libraries…* opens a **Libraries** tab in the main area. A table of the registered libraries shows name, id, location on disk, sources, state, and its position in this project's path (or *not in this path*). The actions are:
      - *New library…*: a name only. The id is made from the name and is unique among the person's libraries, and the folder is under the shared home of libraries (`<app data>/libraries`), so any project can read it (maintainer decision, 2026-10-26). The dialog offers *Read it in this project*, ticked, which also adds it to this project's path;
      - *Add an existing folder…*;
      - *Rename…*, which opens a person's confirmation, because it changes existing metadata (`renameLibraryTool`);
      - *Show in file manager*;
      - *Remove from the list*, which says that it deletes no file.

      The registry does not record which other projects use a library, so the manager shows only this project and says so. Tracking other projects is open.
    - **Resolution path editor.** A pane in the manager, *This project reads, in order*.
      - **Order.** Rows can be dragged, and each row also has *Move up* and *Move down* buttons, so the order can be changed by keyboard.
      - **Policy.** Each row carries a *read-only* switch and a *share* select (never, group, user, public). Sharing is recorded and labelled *recorded, not enforced*, because access control is still open in ADR-0009.
      - **Adding and saving.** *Add a library to the path* lists the registered libraries that are not in it. Saving writes the project's `libraries.json`. It is a person's edit, so it needs no confirmation dialog.
      - **Precedence.** A line under the list states it: *when the same work is in two libraries, the higher one is listed first; nothing is merged.*
    - **Same work in several libraries (removed).** There is no Same work view and no copy action. When the same work is in two libraries, the one from the first library declared in the project is the one shown.
    - **Every import asks where it goes.** A folder import, a `.bib` file or a drop from Discover asks for the destination library. The default is the first writable library in the path, and read-only libraries are not offered.
19. **A folder of PDFs becomes a library through a reviewable, resumable import** (#190). The mockup is [`folder-import.html`](../design/mockups/folder-import.html).
    - **Entry points.** *Import a folder of PDFs…* is offered in three places:
      - in the Library side panel's add menu;
      - on a folder in the Files tree;
      - in Discover's drop zone, the same as today.

      All three open the same **Import** tab.
    - **Setup.** The tab asks for three things:
      - the folder, from the native dialog. Subfolders are included, symbolic links are not followed, and the tab says both;
      - the destination library (decision 18);
      - *Look up DOIs online*. It is **off by default** and needs a network grant. When it is off, a DOI found in a PDF is kept and not resolved. The file is then *from the PDF header* or *unidentified*, and the reason says why.

      Before starting, the tab counts the PDFs found and those already in the library by content hash.
    - **Progress.** An import is an app task (decision 16), so its bar is teal. It shows the file count (`File 18 of 52`), the file being read, and running counts per outcome.
      - **Cancel** stops after the current file. What was imported stays, because records are append-only.
      - **Resume** runs the import again. Files already imported come back as *already in the library*, so nothing is duplicated.
      - The task lives in the server, so a window reload keeps it.
    - **Review list, one row per file, nothing dropped.** A one-line summary gives the denominator, for example *52 files: 31 identified, 9 from the PDF header, 4 need a decision, 5 kept as file only, 1 failed, 2 already in the library; 4 files were not PDFs*. Filter chips per outcome carry the same counts. Each outcome has an icon and a word, never colour alone:
      - `identified` reads *Identified*. The DOI resolved, and the row links to its new source.
      - `identified_from_header` reads *From PDF header*. The metadata comes from the PDF itself, and a person may check it.
      - `ambiguous` reads *Needs a decision*, in the warning tokens. Admission left a pending decision. The row's detail lists the candidates, and a person picks one or keeps the file as a new source.
      - `unidentified` reads *Kept as file only*. The source holds the file and its name. A person can type a DOI or a title to identify it, or leave it.
      - `failed` reads *Failed*, in the error tokens, with the reason and *Retry*.
      - `skipped_known` reads *Already in the library*, and links to the existing source.
    - **Where a source came from.** The reference detail's *Full text* block names its origin: *Imported from `papers/smith2019.pdf` · import I-0007 · 2026-10-25*. It also shows how far the source is indexed for retrieval (*Full text*, *Abstract only* or *Not indexed*), the same label as the table's *Searchable* column.
    - **Not yet built.** Picking a candidate for an ambiguous file and typing a DOI for an unidentified one need library operations that do not exist yet (#190). They are designed, and the screen marks them as not available.

### Working without models or network

20. **Everything that is not agentic works with no model, and without a network only what needs the network degrades, and it says so.** The views read and write through the server's own calls into the library, ledger, writing and notes, never through the agent. The model is reached only through `pi-driver`.
    - **With no model** (no key, no provider, no connection to one), the Agent view and the agent's items in menus show *agent unavailable* with the reason. Everything else works, among it:
      - the library, its search (`library_retrieve`, lexical and local) and the reference detail;
      - manual keyword and concept curation, the review queue and the taxonomy, which run on deterministic normal forms and controlled vocabularies (decision 9);
      - maps, notes and the manuscript editor and build;
      - importing a folder of PDFs, and importing `.bib`, RIS or CSL-JSON files;
      - the ledger views and confirmations.
    - **The app never waits on the agent.** It never starts a model session at launch. A session starts only when a person uses the agent.
    - **With no network,** a model may still run if it is local, and these degrade:
      - provider search (OpenAlex, Crossref, arXiv and the others) and DOI lookup, which say *offline* and return no results, never an error that looks like an empty answer;
      - base-map tiles and the first install of a toolchain.

      What is already stored keeps working.
    - **Tests hold it.** The UI tests run with no driver, no network and no key. A test starts the app with the agent unavailable and checks that the Library view works.

### Models and providers

21. **The app owns model routing and provider connections. The code process receives its models from the app, and the UI names kinds of work, never agents.** Decided by the maintainer on 2026-10-25. The mockups are [`settings-models.html`](../design/mockups/settings-models.html) (which now also draws the providers; they had a page of their own, `settings-providers.html`, until the shell was simplified).
    - **Connecting a provider.** Settings → Models has a **Providers** section with a *Connect a provider…* flow. There are four ways to connect:
      - **API key:** typed into a masked field, or read from a named environment variable.
      - **Sign in with a subscription account:** the provider's own login, where Pi supports it.
      - **Local endpoint:** a base URL and no key, for example Ollama or LM Studio on `127.0.0.1`.
      - **OpenAI-compatible endpoint:** a base URL with an optional key.
    - **Each provider row shows:**
      - its state as a status label, *Connected*, *Not connected*, *Checking…* or *Error*. An error states its reason, for example *401 key rejected* or *endpoint unreachable*;
      - how it is authenticated, and the number of models;
      - *Test connection* and *Refresh models*. These are a person's explicit network actions, never run in the background;
      - *Edit*, and *Disconnect*.

      The model list shows the context window when the provider reports it.
    - **LLM credentials follow the same rule as data-source keys (decision 14).**
      - **Entry:** a person types them, or they come from the environment. They are never a tool argument and never a project setting.
      - **Storage and secrecy:** they are stored in an owner-only file in the app's data directory, and are never shown back. They never reach a record, a log or a model prompt.
      - **How they reach Pi:** in memory, through the driver's `AuthStorage` compatibility seam. `AuthStorage` is not public API in Pi 1.4, so the seam is named and tested (decision 2). The user's own `~/.pi` credentials are not read.
    - **One routing table, in the app.** The kinds of work are:
      - conversation;
      - literature search, extraction, writing, verification, method review and comparison of reviews;
      - five kinds for code sessions, listed under **Code** and collapsed by default:
        - *code exploration*;
        - *writing and testing code*;
        - *code verification*;
        - *code review*;
        - *independent code judgment*.

      Each kind has a model and a thinking level, capped by the thinking ceiling. A project override is marked *overridden* on the value itself.
    - **Internal mapping, never shown.** Each code kind maps to gentle-pi subagents:
      - code exploration → `gentle-ai-explore`;
      - writing and testing code → `gentle-ai-worker` and `jd-fix-agent`;
      - code verification → `gentle-ai-verify`;
      - code review → the four `review-*` lenses;
      - independent code judgment → `jd-judge-a` and `jd-judge-b`.

      Like the review panels, independent judgment warns when both judges share one model family.
    - **How the code process receives it.** Before each code session the server writes a dedicated agent home under the app's data directory and starts gentle-pi with `GENTLE_PI_AGENT_HOME` pointing to it. That home holds a generated `subagents.json`, with the default model and effort plus one entry per subagent.
      - **The file is derived.** It is regenerated at every launch and never read back.
      - **One adapter owns the format.** A contract test pins the installed gentle-pi version. If gentle-pi's format is unknown or its version untested, the code session is refused with the reason, rather than run with models nobody chose.
      - **The user's own setup is untouched.** The user's gentle-pi configuration in `~/.pi` is not used inside the app and is never modified.
    - **No provider means the agent is unavailable** (decision 20). The Agent view and Settings say *Connect a provider to use the agent*, and nothing else is blocked.
    - **Not yet verified:**
      - subscription sign-in through the SDK, rather than the CLI's `/login`;
      - that gentle-pi honours a generated `subagents.json` under `GENTLE_PI_AGENT_HOME` for every one of its eleven subagents.

      Both belong to the acceptance spike.
22. **A stored key is replaced or removed from the key box, never from the row.** Decided by the maintainer on 2026-10-26. In Settings → Data sources every row whose key is set (or named by an environment variable) shows **Replace key…** and **Test**; **Remove key** is inside the key box, beside Cancel. The mockup [`settings-sources.html`](../design/mockups/settings-sources.html) shows one row with *Remove key* and another with *Replace key…* as two illustrated states, and it does not say how a person removes a key that was replaced; this decision makes the row uniform. The parity gate's allowances for IEEE Xplore's row cite this decision.
23. **The Providers section lists only the providers that are connected.** Decided by the maintainer on 2026-10-26. In Settings → Models, [`settings-models.html`](../design/mockups/settings-models.html) draws, besides the connected rows, a second illustrated state with rows that are *Not connected*; the app does not list a provider the person has not connected. The way to add one is *Connect a provider…*. The parity gate's allowances for the not-connected rows cite this decision.
24. **Panels can be hidden and shown.** Requested by the maintainer on 2026-10-26, who could resize the panels but found no way to hide them, and who rejected two placements (title bar, then a button in the side panel's header). The mockups draw no such control; `docs/design/identity.md` makes the panels resizable. **Side panel:** as in VS Code, pressing the activity that is already open hides the side panel and pressing it again shows it; pressing another activity shows a hidden side panel as it opens; Ctrl+B does the same. **Dock:** a button at the right end of its tab strip (*Hide dock*, Ctrl+J), and a hidden dock leaves a 28 px strip at its edge with *Show dock*. A view with no dock draws no dock button. The parity gate's allowances for the dock button cite this decision.
25. **Discover is its own section of the Library side panel, not an entry under Vocabulary.** Decided by the maintainer on 2026-10-26, who asked to change the design. The side panel of the Library activity has a **Discover** section, with the row *Search literature*. **Amended by the maintainer on 2026-10-30:** the sections are ordered *Libraries*, *Vocabulary*, *Discover*, *Saved searches*, so the vocabulary sits next to the libraries it describes and Discover sits next to the searches it saves. The six mockups that drew *Discover* inside *Vocabulary* (`library.html`, `discover.html`, `keywords.html`, `keyword-review.html`, `keyword-map.html`, `taxonomy.html`) were changed by the maintainer's request and their accessibility snapshots regenerated; the app follows them. **Amended by the maintainer on 2026-10-31:** the vocabulary map is not a tab of Keywords. The Vocabulary section of the Library side panel lists four rows, in this order: *Keywords*, *Review queue*, *Taxonomy* and *Vocabulary map*, and each is a view with its own route (`#/library/keywords`, `#/library/review-queue`, `#/library/taxonomy`, `#/library/vocabulary-map`). *Vocabulary map* has its own row and route because it shows theme hubs as well as keywords, so it is no longer only a keyword view. The Keywords | Map view tab strip is gone: the app draws none, and [`keywords.html`](../design/mockups/keywords.html) draws none. The mockup `keyword-map.html` is now [`vocabulary-map.html`](../design/mockups/vocabulary-map.html), with `vocabulary-map.js`; the earlier name in this decision is the same page. Who owns the vocabulary is decided by [ADR-0038](0038-vocabulary-belongs-to-the-library-projects-select.md), its index by [ADR-0039](0039-derived-sqlite-index-for-vocabulary-and-project-keywords.md), and the taxonomy's change log by [ADR-0040](0040-taxonomy-has-no-versions-only-a-change-log.md). The differences that remain on the Keywords migration state are recorded in [ADR-0041](0041-vocabulary-views-and-the-map-route.md).
26. **The provider list, names and connect methods come from the model library's catalog, through the server; the UI hardcodes none.** Status: Accepted and built (checked against the code on 2026-12-25; it said "Proposed" until then). In Settings → Providers, `settings-providers.html` (now part of [`settings-models.html`](../design/mockups/settings-models.html)) draws a *Provider* select with seven options and fixes which of the four *How to connect* choices is enabled per provider. The app builds the select from the rows of `providers.list` (`id`, `name`), enables each radio only if it is in the selected row's `methods`, and builds the note under the select and the label *Sign in with {name}…* from the row. The select therefore has more options than the mockup's seven, the radios' enabled state is data-driven, and the sign-in button is live for every provider whose `methods` include `subscription`. The select opens on the first row (the mockup opens on Anthropic), so the radios' initial state follows that row. The parity gate's allowances for the extra options cite this decision.
27. **Provider plugins are managed from a section of Settings → Providers.** Status: Accepted and built (checked against the code on 2026-12-25; it said "Proposed" until then). Added to `settings-providers.html` (now part of [`settings-models.html`](../design/mockups/settings-models.html)) at the maintainer's request: the section *Provider plugins* lists the plugin packages the person added, with *Remove* on each, and adds one from a full local path. The list is global to the user, never a project setting, and every project on the machine sees the same plugins. Adding a plugin runs its code, and it sees the keys given to its providers, so the section carries a warning and a plugin is loaded only from a path the person typed. After an add or a remove the provider select is read again, so it gains or loses that plugin's providers. A plugin that fails to load shows the fixed text *The plugin could not be loaded.* and the app never shows a plugin's own error text. With no plugin the list says *No plugins added.*, drawn as a plain note inside the card; the mockup's *Mockup:* notes are mockup-only.
    Under the list, *Found on this machine* offers plugins from a short list of known ones. A known plugin is offered only when the program it drives is on `PATH` and its package is installed where Pi installs packages; with none found the block says *Nothing found on this machine.* Offering never runs anything: the server only looks for the program and the package. *Add* does run the plugin, through the same `plugins.add` as a typed path. The *Claude Code* plugin is offered at the maintainer's request, and whether Anthropic's terms allow it for the person's use is the maintainer's question to own; the row says to check it.
    **Revised 2026-10-26 (maintainer):** the app is independent of any other Pi on the machine. Its plugins are Pi packages kept in the app's own folder, `<data>/pi`, and are found by searching the plugin registry (npm packages tagged for Pi) from a *Find plugins* block, and installed from the app. A search is one explicit request to the npm registry, sent only when the person presses *Search*, and it is refused offline with a short message; nothing is searched on opening the page. Installing downloads the package into that folder and never runs its install scripts; the plugin is kept only if it loads and adds a provider. The *Found on this machine* offer is now an *Install* of the known package, and an installed plugin stops being offered. A plugin can still be added from a folder. The rows show the plugin's name and never a path, and removing uses an id the UI never shows. The app never reads another Pi's settings, packages or credentials.
28. **The app keeps what it knows in two folders of its own, and reads nothing from any other agent.** Status: Accepted and built (checked against the code on 2026-12-25; it said "Proposed" until then). *Configuration* (provider settings, the credentials file, the subscription sign-in file, the app's own Pi environment `pi/`, and Electron's own state) lives in the operating system's place for an application's files: `~/.config/kinquiria` on Linux (`$XDG_CONFIG_HOME` honoured), `~/Library/Application Support/kinquiria` on macOS, `%APPDATA%\kinquiria` on Windows. *Data* that belongs to the person and is shared by every project (the libraries and their registry, the embedding model, the list of recent projects) lives in `~/.kinquiria`. Deleting the configuration resets the app without losing a library. `KINQUIRIA_CONFIG_HOME` and `KINQUIRIA_DATA_HOME` name either folder, `KINQUIRIA_HOME` one folder for both (isolated runs and tests). Projects live wherever the person chooses.


### Agent modes

17. **One agent in the UI, with two kinds of session: research and code.** A person talks to one agent, the orchestrator (ADR-0012 decision 1). It delegates underneath, and the UI never names an internal agent: no posture names (scout, worker, verifier, critic, judge, writer) and no gentle-pi. The trace shows the work being done ("searching the literature in the background", "independent review · 2 reviewers", "writing and testing code"), its state and its result. It does not show who inside the system does it. The activity bar's first entry is **Agent**. It opens the conversation full width, with the session list in the side panel, grouped by kind. The dock's Agent tab shows the current session from any other view.
    - **Research session:** the orchestrator as everywhere else in this record.
    - **Code session:** the same orchestrator, with a minimal code-mode prompt, bound to a code subject's repository.
      - **The orchestrator stays thin.** It reads the request and gathers what the project knows. It then delegates the code work to gentle-pi, which runs as a separate Pi process (ADR-0012 decision 7) with the grounding pack below and the orchestrator's brief.
      - **gentle-pi keeps full responsibility for the code:** its own prompt, its test-first discipline and its review lifecycle. The orchestrator does not write code itself.
      - **A grounding tool pack, read-only:**
        - `workspace_search`/`workspace_read` (ADR-0014);
        - `library_retrieve` (ADR-0007);
        - the ledger queries (`ledger_lineage`, `ledger_findings`);
        - discovery search.

        It is available to both the orchestrator and the delegated code process. It is the code process's only door to the project's retrieval (the RAG of ADR-0007). When embeddings or hybrid ranking are added, they go inside `library_retrieve` and `workspace_search`, so code sessions get them with no other change. The `degraded` and `no_evidence` outcomes reach the code process too.

        The tools query the server, never the research directory's files. That keeps the separation `code.ts` enforces between a code repository and the research directory.
      - **A short grounding brief**, injected as a prompt section into the delegated code process. It tells it to:
        - take equations, parameters, constants and methods from the project's sources and notes;
        - cite the source and locator in a code comment or docstring;
        - say "not found in the project's sources" instead of filling a gap from memory.
    - **What does not change:**
      - The code process cannot write to the ledger, library or notes. A finding it wants recorded becomes a proposal (decision 4).
      - Runs started from a code session are still `Run`s with their environment digest (ADR-0016). Network and execution grants are the same as for any agent execution (decision 13).
    - **Configuration names tasks, not agents.** Settings choose a model and thinking level per kind of work: literature search, extraction, writing, verification, method review, comparison of reviews, and code. The mapping to postures and to the code process is internal.
    - **What this changes in ADR-0012:** decision 7 keeps gentle-pi as a separate Pi process started by the orchestrator. This adds an interactive code session in which the orchestrator delegates to it repeatedly with the grounding pack, instead of once with `--no-extensions` and a single brief.

### Background work

16. **Long work runs in the background, and the app tells a person when it changes state.** Background work includes:
    - delegated subagents and panels (ADR-0012);
    - delegated sweeps (ADR-0014);
    - LaTeX builds;
    - environment installs;
    - discovery and acquisition batches;
    - notebook runs and remote jobs (ADR-0087).

    Every one of them is a **task** with an owner (the agent or the app), a state (queued, running, needs you, done, failed, cancelled) and a link to its result.
    - **One task list.** The server keeps the tasks and their history, so they survive a window reload. A Tasks panel shows running tasks with progress and lets a person cancel one.
    - **Notifications by urgency.**
      - *Needs you* (a confirmation, a proposal waiting, a key to enter) stays in a notification center until it is handled, and raises a badge. The message of a question that stops the agent stays on screen until it is closed; that of something that only waits to be decided (documents to review, proposed keywords) closes by itself, and is not shown to who is on its page (2026-12-29).
      - *Done* shows a short toast and stays in the center. There is no toast for what the person is looking at: the page of the work that ended, or the conversation that finished (2026-12-26).
      - *Failed* shows a toast with the reason and a link to the log.
      - When the window is not focused, *needs you* and *failed* also raise a native OS notification. *Done* does so only when a person asked to be told.
      - A notification never steals focus and never runs anything by itself. Opening it goes to the result.
    - **Colour roles hold.** The agent's tasks are marked indigo, the app's teal, and failures use the error colour. A finished check result keeps its own check-state colours.
    - **Settings decide the noise.** Each kind can be turned on or off for native notifications and given quiet hours. *Needs you* cannot be silenced in the app, only outside it.

### Visualization

15. **One visualization layer of our own, with a single API and theme, over three engines chosen by the kind of content.** Every view draws charts, graphs and maps through our layer, which maps the design tokens to each engine's theme and gives every figure the same export (decision 9). No view uses an engine directly.
    - **Charts and point clouds: Apache ECharts** (Apache-2.0), with ECharts-GL for 3D scatter and point clouds. It covers the charts and exports SVG and PNG. It no longer draws graphs (see the next bullet).
    - **Graphs: Cytoscape.js** (MIT, version 3.34.4 checked 2026-10-27), changed by the maintainer on 2026-10-27 from ECharts. It draws every data graph: the keyword map, the co-authorship, citation and co-occurrence networks, the notes graph and any later network. The reasons, checked on 2026-10-27:
      - **Groups are real containers** (compound nodes), laid out by `fcose` (MIT), instead of colours only.
      - **Cards as nodes work, and can be real HTML.** In the cards look, each node is a placeholder in Cytoscape and the card is HTML laid over the canvas and moved with every pan, zoom and drag (`gv-card`: crisp text, the page's own tag styles, tag buttons that focus the graph, drag and wheel forwarded to the graph). A spike on six notes worked, including dragging a card by 100 px exactly and focusing a tag. Cost: one DOM element per node, so it suits hundreds of notes, not thousands; past that the points look is used. The same card is also drawn as an SVG image for the SVG export. Editable cards stay in the canvas below.
      - **Measured on a synthetic graph, headless, one run, this machine:** `fcose` in draft quality took 107 ms for 300 nodes and 392 ms for 1,500. Cytoscape's own Markov clustering took 1.0 s for 300 nodes and 248 s for 1,500, so it is not used. Grouping by connections uses Leiden from `networkanalysis-ts`, which this decision already adopts (see the clustering bullet of decision 9); `graphology-communities-louvain` (MIT) was also measured and is faster (19, 43, 114 and 415 ms for 300, 1,500, 5,000 and 20,000 nodes) but would add a second clustering library.
      - **Size:** `cytoscape.min.js` is 428 KB, 137 KB gzipped.
      - **WebGL is optional** (`webgl: true`) and limited: edge arrows draw as triangles only and only simple node shapes use the fast path. It is not tested here; the canvas renderer is the default.
      - **Export:** PNG and JPG come with Cytoscape. SVG does not: the `cytoscape-svg` extension is GPL-3.0 and is not used, so `GraphView` writes its own SVG from the model's positions and styles.
      - **Accessibility:** it draws on a canvas, like ECharts did, so the figure needs a text alternative and the lists the views already offer; not tested.
      - **Cost of the change:** `vocabulary-map.js` (`keyword-map.js` until 2026-10-31) and the notes graph are rewritten over Cytoscape; ECharts stays in the pages that draw charts.
      - **D3.js was evaluated and not chosen as the graph engine (2026-10-27).** D3 7.9.0 (ISC) is a toolkit of modules (selection, transition, force, zoom, hierarchy), not a graph engine: it has no graph model, no styles or selectors, no compound groups and no hit testing on canvas. A spike drew the six notes with `d3-force` and real HTML cards in `foreignObject`: the cards are crisp, selectable and interactive, the motion is organic, and SVG export is trivial because the picture is DOM. Against it: groups needed hand-written hulls and overlapped, because `d3-force` does not lay out containers; selection, dimming, legend, zoom wiring, tooltips and exports would all be written by us; SVG with HTML cards will not scale past a few thousand nodes. `d3-force` took 5.9 ms per tick for 300 nodes, 42 ms for 1,500 and 145 ms for 5,000 (same synthetic graphs), so a live simulation is smooth to about a thousand nodes. D3 modules stay available inside `GraphView` for a specific effect; none is adopted now.
      - **Motion lives in `GraphView`.** When data or grouping changes, nodes glide to their new places while the view follows, new nodes fade in, and selection and filters ease through style transitions (Cytoscape `animate` and `transition-*`, measured as a node moving 274 px in about 570 ms with an ease-in-out curve). It is skipped when the system asks for reduced motion. A live physics layout (`cytoscape-cola`, MIT) is the option if the maintainer wants nodes that keep settling while dragged; it is not adopted.
      - **One graph view for every data graph (maintainer, 2026-10-27).** All of them are drawn by one component, `GraphView`, over Cytoscape. It owns the layout, the theme colours read from the tokens, the node and edge grammar (size by count, shape and colour by group, edge style by kind so colour is never the only cue), points or cards as the node look, selection and labelling, zoom and fit, the legend with its denominators, and export. A view supplies data (nodes, edges, groups, details) and nothing else; it never configures the engine. The mockups `vocabulary-map.html` (`keyword-map.html` until 2026-10-31) and `notes.html` are the two current examples of the same view.
    - **Editable canvases: HTML.** Mind maps and canvases are documents of editable text, not data graphs, and their cards must stay editable, so their nodes are DOM cards and their edges SVG. They are built with xyflow / React Flow (MIT). This cannot be WebGL, because text in WebGL cannot be edited, selected or read by assistive technology.
    - **Spatial: three.js** (MIT), only inside viewer plugins (decision 11) for meshes, fields and molecules.
    - **Geographic: Kepler.gl** (MIT, built on deck.gl and MapLibre GL), as a viewer plugin for geospatial research. It renders millions of points and aggregates on the fly: hexbins, arcs, time.
      - It ships its own panels and theme, so the plugin themes it from our tokens as far as its API allows. Where it does not, the difference is accepted inside the plugin's area.
      - It runs inside its own Redux store, separate from the app's state.
      - Its map export is raster (image) plus HTML and CSV. A map figure therefore leaves the app as PNG with its caption and attribution, never as SVG or PDF.
      - Base-map tiles come from a provider the person configures in Data sources, with its attribution shown on every map and in every export. The default is no base map.
      - `tile.openstreetmap.org` is never a default, because its policy does not allow heavy use.
      - Tile requests are network access and need a grant.

### Runtime

12. **Toolchains are managed environments.**
    - pixi over conda-forge installs Python, R, Julia and TeX into the app's data directory, without root or a system package manager. Julia comes from the `julia-forge` channel, which repackages the official binary unmodified.
    - A first run creates a small base environment that holds `jupyter_server`. Everything else is created on demand behind a permission card.
    - A project's `pixi.toml` and `pixi.lock` define its environments.
13. **Agent-initiated processes run in a sandbox, or do not run.** Kernels, builds and every command the agent runs go through `@anthropic-ai/sandbox-runtime` (Apache-2.0, a beta research preview, so it sits behind our own adapter). It uses bubblewrap on Linux, `sandbox-exec` on macOS, and a dedicated local account with a Windows Filtering Platform egress filter on Windows. The server configures it from the grants. If the sandbox cannot be set up, agent execution is refused, following Claude Science. A process the user starts by hand from the UI is not agent execution.
    - **Per command, not the whole of Pi.** Pi's own example extension (`examples/extensions/sandbox/index.ts`) replaces the built-in `bash` with one built by `createBashTool` whose operations call `SandboxManager.wrapWithSandbox(command)`. Pi's model calls therefore stay outside the sandbox and need no network grant.
    - **Overriding `bash` is not enough.** Pi says other tools still run on the host unless they delegate their operations (`docs/containerization.md:183`). We also override `read`, `write`, `edit`, `grep`, `find` and `ls` through their operation interfaces (`ReadOperations`, `WriteOperations`, `EditOperations`, as in `examples/extensions/ssh.ts`), with the same path grants. Our own extension tools (ledger, library, discovery) run on the host and must check grants in their own code.

### Settings

14. **Settings have two levels, and secrets have one.**
    - **User defaults** live in the app's data directory and apply to every project.
    - **Project overrides** live in the project as a readable file. Every overridden value is shown as such.
    - Settings cover four things:
      - the model and default thinking per kind of work, with the thinking ceiling and panel sizes. Decision 21 gives the routing table and how each kind maps internally to postures and to the code process's subagents;
      - data sources and their credentials;
      - system-wide tools (TeX, language servers, kernels, GROBID, viewer plugins) and package sources;
      - permissions and the sandbox.
    - **Credentials are never project settings.** They are the seven names in `packages/discovery/src/credentials.ts`. A person types each into a masked field, or it is read from the environment. Its value is stored in an owner-only file, is never shown back, and never reaches the model, a record or a log (ADR-0008).
    - **The agent cannot change settings.** It can only propose a change, for example a missing package, as a proposal card (decision 4).

## Options considered

### Shell — Tauri

- **Pros:** much smaller binary and lower idle memory, with the system webview instead of a bundled Chromium.
- **Cons:** Pi and our packages need Node, so Tauri must still ship a Node sidecar, which removes much of the size advantage. It renders through a different engine per platform: WebKitGTK on Linux, WKWebView on macOS and WebView2 on Windows. Our heaviest views (pdf.js, WebGL graphs, notebook output, VTK) would have to be tested on all three. The backend is Rust, a second language.
- **Rejected because:** the maintainer prefers the more mature project once WebKitGTK is a doubt. pi-agent-desktop shows that Tauri with a bundled Node and the Pi SDK works, at the price of requiring WebKitGTK 4.1 on Linux, so the doubt is about our heavier views, not about Pi. The UI stays a web app with no shell API in it, so moving back is a change of shell, not a rewrite.

### Driving Pi — RPC subprocess with a loopback WebSocket (the first draft of this record)

- **Pros:**
  - process isolation from Pi;
  - only the public JSONL protocol, so Pi upgrades are decoupled;
  - OpenScience uses the same loopback pattern.
- **Cons:**
  - `workbench-tools` and the sandboxed tool overrides would have to be separate `-e` packages calling back into the server over a second channel;
  - the WebSocket opens a local port that any process of the same user can try.
- **Rejected because:** neither Pi desktop app examined uses RPC; both embed the SDK. The driver keeps RPC as the exit.

### Shell — Electron (chosen)

- **Pros:** one Chromium on every platform, Node already inside, mature packaging and updates, and the same pattern as OpenScience.
- **Cons:** heavier binary and memory, and Chromium security updates to track.

### Browser only, served by the server

- **Rejected for now because:** it lacks native windows, file dialogs and updates, and it pushes toward a non-loopback server, which stays deferred. Decision 2 keeps it possible.

### A VS Code extension set, or a code-oss/Theia distribution

- **Pros:** an editor, LSP hosting, terminals and LaTeX Workshop already exist.
- **Cons:** the layout is code-first. Custom views live inside editor panes, and a distribution is a fork to maintain.
- **Rejected because:** a fork breaks the rule against forks, and the extension API cannot give the science-first layout the maintainer asked for.

### Manuscript — Markdown with Pandoc as canonical (the current `writing`)

- **Rejected by the maintainer:** LaTeX is the standard in the target fields. The ledger projection is kept and only its LaTeX surface changes (decision 6).

### Review markup inside the `.tex` (`changes`, CriticMarkup, comment conventions)

- **Pros:** one file, visible to any editor.
- **Cons:** pollutes the source coauthors compile, conflicts with journal classes, and is hard to anchor to claims.
- **Rejected as storage,** kept as a possible export.

### Visualization — three.js for everything

- **Pros:** one dependency, and strong for 3D and large scenes.
- **Cons:**
  - it has no axes, scales, legends or layouts, so a charting library would be built on top;
  - its `SVGRenderer` does not support textures and handles text poorly, while vector export with captions is a requirement (decision 9);
  - editable text in mind maps does not belong in WebGL.
- **Rejected because:** it moves the cost into building a charting and canvas toolkit. three.js stays for the spatial content it is best at.

### Maps — Leaflet

- **Pros:** small (about 40 kB), BSD-2-Clause, simple, and independent of any framework.
- **Cons:** no WebGL, so it is slower on large datasets, and it has no spatial aggregation.
- **Rejected because:** the maintainer preferred Kepler.gl's orientation to analysis.

### Maps — deck.gl and MapLibre directly, without Kepler.gl

- **Pros:** the same rendering as Kepler.gl, fully inside our layer and theme.
- **Cons:** the exploration UI (layer panel, filters, time playback) that Kepler.gl provides would have to be built.
- **Not chosen for now.** It is the exit path if Kepler.gl's own UI, its alpha releases or its raster-only export become a problem.

### Runtime — Docker or another container engine

- **Rejected because:** it needs a daemon or a desktop product on macOS and Windows, and the organizational licensing of the desktop product is a barrier. It also does not install the toolchains a user's other tools can share. The dev container stays for development.

### Runtime — micromamba instead of pixi

- **Pros:** proven by Claude Science, and a single binary.
- **Cons:** no project lockfile as a first-class object.
- **Not chosen because:** pixi's lockfile is the `env_digest` the `Run` needs. Both use conda-forge, so switching later is cheap.

## Consequences

### Positive

- Each view sits on a component that already exists and has a permissive license or a process boundary. Nothing is forked.
- Coauthors keep a plain `.tex` that compiles without the app.
- Review, mind maps and notes are readable files that survive the app.
- The agent can work across views, and nothing it writes is final without a person.
- Notebook results enter the ledger through `Run`s with a lockfile digest.
- One UI codebase serves all three platforms.

### Negative

- Electron's installer and memory are heavier than the "as light as possible" goal.
- `packages/writing` must learn LaTeX. The Markdown coupling is local: `{{value:…}}`/`{{claim:…}}` placeholders (`writing.ts`) and splitting sections on `## ` (`schema.ts:56`), in a package of about 815 lines. Section rules move to `\section`, values to generated macros and claims to sidecar bindings. Its Markdown path becomes secondary.
- Notes anchored in PDFs inherit the locator problems seen in M0, where quote matching failed on hyphenation, math and page breaks. The structural address must decide where the anchor goes, as ADR-0006 says, and the quote is only supporting evidence.
- One notes folder that people, the agent and the index all write to needs the same conflict and recovery care as the ledger. That includes edits made in other editors while the app is closed.
- Sidecar anchors drift when the file is edited outside the app. Re-anchoring can fail, and orphaned items are real work for the user.
- LTeX+ ships a Java runtime and LanguageTool's memory footprint, and a structure LSP is a second language server to run.
- First-run and on-demand environments download gigabytes and can fail on slow or filtered networks. A corporate mirror setting will be needed.
- The Windows sandbox is weaker, and sandbox-runtime's README documents why:
  - it needs a one-time elevated install;
  - its network filter stops commands that connect directly, but not code written to defeat it (a thread that impersonates the anonymous token, or a token derived from its own);
  - DNS, SMB shares and WSL are not fenced;
  - Schannel-based clients do not work inside it;
  - tools installed under the user's profile are unreachable without a profile read grant, which affects managed environments in the app data directory;
  - grants apply to the whole session, not per command.
  Windows therefore gets a weaker, labelled guarantee, or no agent execution at all. That choice is open.
- On Linux the sandbox needs bubblewrap, socat and ripgrep installed system-wide. A `.deb` or `.rpm` can declare them as dependencies; an AppImage cannot, so the app has to check for them at start and name what is missing.
- A code session delegates to gentle-pi with our grounding pack loaded in the same Pi process. Their tool names must not collide, and a gentle-pi update can change how its prompt interacts with the grounding brief. Whether the code process actually prefers project sources over its own memory is a hypothesis to measure, not a property of the brief.
- Hiding internal agents makes the UI simpler, but a person can no longer tell from the UI which model did which part. That information stays in the recorded `Run` and the check records, and is shown in a detail view on request.
- Kepler.gl's 3.3 line is in alpha, it pins React 19 and react-redux 9, and its UI does not follow our design system.
- Four visualization engines (ECharts, Cytoscape.js, three.js, Kepler.gl) plus the xyflow canvas are five dependencies to keep themed alike. Our layer hides them, but every token change must be mapped five times, and export must look the same from each. ECharts-GL has many open issues, and how active its maintenance is was not checked.
- Overriding seven built-in tools couples us to Pi's tool-operation interfaces, which can change between releases.
- Embedding the SDK ties the server to Pi's in-process API and its release cadence. pi-gui needed compatibility seams for private APIs, and we should expect to as well. A Pi failure takes down the server, though not the window.
- Whether pi-subagents (ADR-0012) loads and runs its children correctly inside an SDK session hosted in a utility process, rather than under the CLI, is unknown.
- Tectonic lacks `--shell-escape` (minted and similar), so TeX Live remains needed for some documents.

### Neutral

- The deferred remote server is untouched. The message layer between the renderer and the server is the seam where a WebSocket transport, and later a remote one, would attach.

## Acceptance spike (to run before this becomes Accepted)

On Linux first, then macOS and Windows:

1. Electron launches the server as a utility process, connected to the renderer by a `MessagePort`, and the server creates an SDK session through `pi-driver`. A turn streams to the agent view, a confirmation dialog is answered from the UI, and pi-subagents runs a background `scout` in that session.
2. A `workbench-tools` proposal lands in an open `.tex` as a pending tracked change and is accepted from the side panel.
3. A comment survives an outside edit above it (re-anchored) and becomes orphaned when its quoted text is deleted. A PDF highlight saved as a note shows up in the note index, in a map node and in an agent search, all from the same file.
4. latexmk or Tectonic builds a real paper from the maintainer's corpus, and SyncTeX jumps both ways.
5. pixi creates Python and R environments without root, and a kept cell output becomes an Artifact whose `Run` carries the lockfile digest.
6. A sandboxed agent command cannot read outside the project or reach a host absent from the grant. The sandbox is refused cleanly where it cannot be set up.
7. Idle memory and installer size are measured and recorded, so the weight cost is known, not assumed.

### What the shell spike observed (Linux, 2026-10-25)

- **Process architecture:** `utilityProcess.fork` runs the ESM server entry. Main hands the server and the window the two ends of a `MessageChannelMain`, and opens no TCP port. A request from the renderer goes through the preload, the port and the utility process and comes back. The test asserts that the server's pid differs from main's (`tests/ui/src/electron.spec.ts`).
- **Renderer isolation:** in the renderer, `require`, `process` and `module` are undefined. `window.workbench` exposes exactly `request` and `subscribe`. `contextIsolation` and `sandbox` are on, read back from main.
- **Headless runs:** Electron 45 runs with `--ozone-platform=headless` and no display server at all. With no display, `show: false` alone exits with code 1.
- **Strict CSP and CodeMirror:** the page CSP is `style-src 'self'`, and CodeMirror writes a `<style>` element, which the policy blocks: three console errors and an unstyled editor. The editor now mounts in an open shadow root, where `style-mod` adopts a constructable stylesheet, which the policy allows. Custom properties inherit through the shadow root, so the tokens still apply. Tests read the cursor through `shadowRoot.getSelection()`.
- **Typed errors across the context bridge:** Electron's `contextBridge` rebuilds an `Error` on the page's side from its message alone, so a `code` or `data` set in the preload never arrived. The preload rejects a plain object `{ code, message, data? }`, which is copied whole, and the renderer (`withTypedRefusals` in `transport.ts`) turns it back into the same typed error the browser transport throws. A conflict keeps its current revision this way. `window.workbench` still has exactly `request` and `subscribe`.
- **xyflow's stylesheet:** `@xyflow/react/dist/base.css` is imported through Vite as it ships, with no patch, so no `<style>` is injected. It reads about 30 `--xy-*` variables it never defines, and `map.css` sets each to a token. The Map view loads with `React.lazy`, so xyflow and its stylesheet are their own chunks (the main script is 633 kB, and the map chunk 198 kB). The attribution link is hidden (`hideAttribution`), which the MIT licence permits and xyflow's docs ask of Pro subscribers; the maintainer should know.
- **Test transport:** the Playwright app specs run the Vite build in headless Chromium against `serveHttp`: HTTP POST plus Server-Sent Events on `127.0.0.1` with the per-launch token. The `/events` route takes the token in the query, because `EventSource` cannot set headers. An open stream means `waitUntil: "networkidle"` never settles, so the specs wait for `load` and the status line.
- **Headless Electron:** without a display, `show: false` alone exits with code 1. `--ozone-platform=headless` makes the Electron specs pass with `DISPLAY` and `WAYLAND_DISPLAY` unset. A hidden window is 1 × 1 px, so the tests call `setContentSize` before clicking. Electron tests set `XDG_CONFIG_HOME` to a temporary directory.
- **Shared mockup stylesheets collide.** The renderer imports the mockups' own CSS (`mockup.css` and the page stylesheets) to keep one source of truth, but those files were written per page, and some class names mean different things on different pages (`.summary`, `.act`, `.src`). A visual review on 2026-10-26 found and fixed four such collisions with view-scoped rules. More may exist on states nobody opened. Splitting the shared rules out of the page stylesheets, or scoping them per view, is open. Done on 2026-12-26: each selector has its rules in one mockup stylesheet, and a test keeps it (`packages/workbench-app/test/mockup-styles.test.ts`).
- **Spike items:** only part of item 1 ran. The utility process and the `MessagePort` work. A turn streams to the Agent view and a dialog is answered from the UI, but over the scripted driver, not an SDK session. Items 2–7 did not run.
- **Not observed:** an SDK session through `pi-driver`, a real dialog, pi-subagents, a `workbench-tools` proposal in a `.tex`, comment re-anchoring, a real build or SyncTeX, pixi environments, the sandbox from the UI, a packaged app or ASAR, macOS and Windows, memory and installer size, and bundled IBM Plex fonts (the renderer falls back to system fonts). The native dialogs and the image embed in the Map view were not driven by a test either.
- **Electron binary:** Electron 45.0.0 publishes no install script, so its binary is fetched explicitly with `pnpm --filter @kinquiria/workbench-app setup:electron`.

## Compliance

Complies with ADR-0002, ADR-0006, ADR-0011, ADR-0012 and ADR-0016, and with the grants of the first design, which it starts to enforce through the sandbox. It amends the writing layer of that design: LaTeX becomes the canonical manuscript format, generated macros replace placeholders for LaTeX, and Pandoc leaves the manuscript path and becomes an optional exporter. MCP stays a boundary for tools of others: `workbench-tools` is our own Pi extension, not MCP. No dependency is forked or patched: the SDK is used through its public exports, and any private access goes through a named seam, not a patch.

texlab is GPL-3.0-or-later and stays behind a process boundary, installed by the user's environment, never shipped by us. The license of each domain viewer is checked at adoption. LanguageTool, inside LTeX+, is used only as a separate process.

## Amendment of 2026-12-24: settings that nothing read

- **Removed**, because what they governed does not exist: `notifications.onlyMine` (the work of other people and of remote computers does not reach the application), the kind `background_started` (the agent starts no work on its own), the switches of the package sources ([ADR-0061](0061-environments-are-made-with-pixi-and-notebooks-run-in-them.md)), the limits of a job ([ADR-0053](0053-kernel-lifecycle-and-long-runs-are-configurable.md)) and `tools.texEngine` ([ADR-0066](0066-first-version-scope.md)). Each returns with what it governs. A settings file that has one still opens; it goes at the next change.
- **Built:** `packages.mirror`, as ADR-0061 says.
- **Usage by kind of work.** Each answer of a model adds one line to `usage/<month>.jsonl` in the application's data folder: when, the kind of work, the tokens and, when the provider's catalogue has a price, the cost. No text and no project is kept. Settings shows the month, for all projects. A cost is always said as an estimate; tokens without a price are said to have none, and are never shown as free.

## Implementation note of 2026-12-26: the history of what ended

Decision 16 says that the server keeps the tasks and their history. The server now writes the last twenty things that ended (a task of the application, a session of the agent, a review) in `.kinquiria/ended-work.json`, and *For you* reads them with `work.ended`, together with the time since when each running thing runs. A window that is loaded again, or a project that is opened another day, still says what happened. What was still running when the application was closed is not listed: it did not end. The file is a memory for the person and no record of the research.

## Implementation note of 2026-12-30: a newer version is told, not installed

Decision 1 gives the updates to the main process. Until the packages are signed (#213) the application does not replace itself: a file taken from the network and run with the rights of the person needs a signature that can be checked, and there is none yet. What is built is that the person knows. An installed application asks GitHub once a day which version is the newest (`app.versions.newest`, `app-version.ts`), keeps the answer in its data folder, and says it once in *For you*, under *Earlier*: it is no decision that waits, so the bell does not count it. The row leads to Settings › About, where the page of the version opens. Nothing of the person or of the project is sent, and *Look for a new version every day* turns it off. A copy that is being developed, and the tests, never ask. When the packages are signed, the same answer is where an update that installs itself begins.
