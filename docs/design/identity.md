# Kinquiria — visual identity and workbench layout

**Status:** first version, proposed with [ADR-0013](../decisions/0013-desktop-workbench.md). Not tested with users. The tokens live in [`tokens.css`](tokens.css), and the mockups in [`mockups/`](mockups/) show them applied.

## Character

**A calm instrument.** The app should feel like a good lab notebook next to a precise instrument: quiet surfaces, plenty of room for text, colour only where it carries meaning. It is professional without being corporate and friendly without being playful. A researcher spends hours in it, so nothing pulses, bounces or competes with the work.

Four rules follow from that:

1. **Colour is information.** Neutral surfaces everywhere. Each saturated colour has one job (table below), and a colour never appears without that meaning.
2. **The agent has a colour of its own.** Everything the agent wrote, proposed or is doing is indigo. A person can tell at a glance what came from the agent and what came from people.
3. **State is never only colour.** Every state has an icon or a label too, for colour-blind users and for print.
4. **Dense where you work, airy where you read.** Panels, trees and tables use a compact desktop scale. Notes, the PDF and the manuscript get generous line length and spacing.

## Name and mark (provisional)

**Kinquiria is the working name.** The product supports the full scientific research lifecycle, from the first question through methods, experiments, analysis and scientific communication. People direct the work; AI assistance is collaborative and optional. This identity does not imply membership in the Gentle ecosystem. Name clearance and domain registration are not part of this design work.

- **Wordmark:** write **Kinquiria** as one word, in IBM Plex Sans semibold. Do not isolate or capitalize “IA”; the AI is not the protagonist. Keep the existing UI and hero scales.
- **Mark:** the owner-supplied logo: a brush-drawn **K** crossed by coordinate axes, with a gold quill whose tip ends the K's tail. The icon is the K, the axes and the quill on a paper-coloured rounded square (navy ink, gold quill); the dark theme uses a navy square with an ivory K. Files: [`mockups/assets/`](mockups/assets/), sources and build scripts in `design/kinquiria-brand/assets/logo/`. In mockups the `<symbol id="mark">` holds both icon images and tokens `--mark-light` / `--mark-dark` pick the one for the theme.
- **Written name in the lockups:** the name begins with the logo's own brush **K**; the rest, “inquiria”, is set in Kaushan Script with the same dry-brush texture, so the name and the mark share one brush.
- **Data curve (icon only):** a dashed gold growth curve with three points climbs from the origin of the axes to the tip of the quill: the quill writes the data. It appears on the icon from 128 px up; below 128 px the icon keeps only the K and the quill. The lockups stay without it.
- **Lockups:** *vertical* (K, quill and axes above the name, the name centred under the vertical axis) and *horizontal* (the name alone written along the x axis, the quill closing the final “a” as the end of the writing). Light and dark variants of each. The logo is raster artwork, so it is used at 16 px and up only as the icon; the lockups are for the start screen, About and documents.
- **Welcome headline:** “From first question to scientific work. Human-led. AI-assisted.” It replaces the literature/evidence-focused tagline in Welcome and its startup background without adding controls or regions.
- **Alternatives (superseded):** the earlier vector open quill, deliberate nib and quill monogram remain as studies only. Compare all three in [`mockups/mark-options.html`](mockups/mark-options.html). Their tradeoffs and monochrome/small-size samples are visible there.
- **Scope:** the name and mark are applied to the mockups and the app. Package scope (`@kinquiria/*`), environment variables (`KINQUIRIA_*`), the app's folders (configuration in `~/.config/kinquiria` on Linux, the operating system's place for an application's files; shared data such as libraries in `~/.kinquiria`) and the project schema (`kinquiria.project/1`) carry the name.

The logo sources (K, quill and word layers, the build scripts and the offline identity boards) live in the local `design/` working folder of the design tool, which is not versioned. What is versioned is its output: the files in [`mockups/assets/`](mockups/assets/), the in-app mark and the window icon.

## Colour

Light theme first, dark theme as an equal. Values are in `tokens.css`.

| Role | Light | Dark | Used for, and only for |
| --- | --- | --- | --- |
| Paper (app background) | `#F6F5F1` | `#141719` | The window behind panels |
| Surface | `#FFFFFF` | `#1B1F22` | Panels, editors, cards |
| Sunken | `#EEECE6` | `#101315` | Inputs, code blocks, the PDF gutter |
| Ink | `#1C2024` | `#E5E7E9` | Body text |
| Muted ink | `#5B626A` | `#9AA1A8` | Secondary text, metadata |
| **Primary — teal** | `#0D6E69` | `#3DB5AC` | The app's own actions: buttons, focus, selection, the mark |
| **Agent — indigo** | `#4B55C8` | `#8E95F0` | Anything authored or proposed by the agent; the agent panel |
| **Supported** | `#2A7046` | `#5CB980` | A check that passed, or support for a claim |
| **Refuted** | `#B4382F` | `#E5766C` | A check that failed, refutation, errors |
| **Inconclusive** | `#875800` | `#D9A441` | Inconclusive checks, warnings |
| **Not run** | `#6B7178` | `#7B828A` | Checks never attempted (`not_run`) |

Human reviewers get author colours from a separate, muted set (`--author-1` … `--author-6`), used only for their comments and tracked changes, as Office does. No author colour is indigo, green or amber, so a person's change can never be mistaken for the agent's or for a check state.

**Charts and graphs** get a categorical palette of their own, `--series-1` … `--series-8`, for clusters, themes and categories. It is based on the colour-blind-safe Okabe–Ito palette, and every colour reaches 3:1 against the surface in both themes. Series colours are used only inside a chart, where its legend defines what they mean, and every series also has a second cue (shape, label or position). They never colour app chrome, and a chart never reuses teal, indigo or the check-state colours to mean a category.

Two surfaces keep their own fixed tokens:
- **The PDF preview** stays white in both themes, as in any PDF viewer (`--pdf-*`).
- **LaTeX syntax** uses quiet tints of ink (`--syn-*`), never a role colour.

Grammar and spelling squiggles use `--inconclusive`, because they are warnings.

## Type

**IBM Plex** for everything. It is one family with sans, serif and mono that were drawn together, it has an engineering character that suits the sciences, and it is licensed under the SIL Open Font License, so the app can ship it.

| Use | Family | Size / line height |
| --- | --- | --- |
| UI (panels, menus, trees) | IBM Plex Sans; a person may choose IBM Plex Serif or the system's letters in Settings › Appearance | 13 / 18 px, 12 px for metadata |
| Headings in panels | IBM Plex Sans semibold | 14–20 px |
| LaTeX source, code, notebook cells | IBM Plex Mono | 13.5 / 21 px |
| Notes, reading views, abstracts | IBM Plex Serif | 16 / 26 px, at most 72 characters per line |
| Equations | KaTeX's own fonts | — |

Numbers in tables and bibliometrics use tabular figures (`font-variant-numeric: tabular-nums`).

## Shape, space and motion

- 4 px grid. Panel padding 12 px, card padding 12–16 px.
- Radius 6 px on controls, 10 px on cards and dialogs, full radius on chips.
- Borders do the separating. Shadows appear only on floating elements (menus, dialogs, popovers).
- Motion is 120–180 ms ease-out, used only to show where something came from or went. With `prefers-reduced-motion` it is off.
- Icons: Lucide (ISC licence), 16 px in the UI and 1.5 px stroke, always with a text label or a tooltip.

## Signature components

These carry the project's ideas into the UI and should look the same in every view.

- **Claim chip:** a full-radius chip with the claim id (`C-004`) and four small dots, one per check dimension, in a fixed order: locator, semantic support, execution, method. Each dot has the colour **and the shape** of its state:
  - supported: filled circle;
  - refuted: diamond;
  - inconclusive: half-filled ring;
  - not run: empty ring.

  Hovering opens the claim inspector.
- **Proposal card:** indigo left border, *"Agent proposes"* label, the diff or the content, and **Accept / Reject / Discuss** buttons. The same card is used for manuscript edits, notes, map nodes and library changes.
- **Tracked change in text:** insertions underlined and deletions struck through, in the author's colour, or in indigo for the agent. It is mirrored by a card in the review panel.
- **Comment card:** author avatar, author colour, the quoted anchor text, the thread and a resolve action. An orphaned comment shows *"anchor lost"* with the quote it last had.
- **Run badge:** the environment name, a lockfile digest shortened to 8 characters and the run state. It links a notebook output or a figure to its `Run`.
- **Progress bar:** thin, teal for the app's own tasks (environment setup, builds), indigo for the agent's work.
- **Menu and popover:** a surface panel with `--shadow-float`, 28 px items and a teal check on the checked item.
- **Sandbox indicator:** a lock in the status bar. It is green-labelled *Sandboxed*, amber *Limited* (Windows) or red *Off — agent execution disabled*.

## Patterns the pages define

Smaller rules that came out of building the pages. They keep the signature components consistent, and the shared styles are in [`mockups/mockup.css`](mockups/mockup.css).

- **App state is teal or neutral.** On and off, connected, installed, installing, ready, not created and the steps of a checklist use the status label: an icon and words, teal when on or in progress, neutral when off. Never the check-state colours, which are reserved for check results. An error may use refuted, and a warning the inconclusive tokens.
- **Overridden.** A row or a setting that differs from the defaults of the project carries a teal *overridden* tag. It is the app's own state, so it is teal.
- **Agent-authored items in neutral lists.** An item the agent wrote sits in the same list as the people's, marked by an indigo bar or dot, an *agent* tag and an indigo sparkle icon. The rest of the row stays neutral.
- **Unpromoted draft.** A claim or item that has not been promoted yet has a dashed neutral tag. It turns indigo only when the agent proposed it.
- **Anchored notes.** In lists, an origin icon says where a note lives: free, on a source, on a claim or on a notebook cell. On a canvas, a note anchored to a passage shows the quote, a strip naming the source and an *Open in reader* link.
- **Wikilinks.** `[[C-004]]` is a teal chip while it is being edited. In a rendered note it is a teal link, dashed when the note it points to does not exist yet.
- **Indigo on a ghost button** is allowed only when the button starts an agent action, such as *Ask the agent about this*. Every other button is neutral or teal.
- **Long dock panes scroll** and keep the primary action pinned at the bottom, so it never leaves the screen.
- **Locked controls.** A confirmation that protects the record cannot be turned off. It shows a lock icon, the label *Always on* and a disabled switch, so the reason is visible and not hidden behind a grey control.
- **Switches** show their state by the position of the thumb as well as by colour.
- **Warnings** use the inconclusive tokens: a soft background, a border and an icon, with the explanation in ink.
- **Retrieval coverage is shown where results are used.** There is no view for managing retrieval. The Library table has a *Searchable* column (*Full text*, *Abstract only*, *Not indexed*) and a filter for it, as status labels in teal or neutral, never the check-state colours. A retrieval call in the agent trace reads `library_retrieve · 9 hits · 3 sources`, and when the index is degraded a small line in the inconclusive tokens says why (*12 of 214 sources are abstract-only*). A retrieval that finds nothing reads `library_retrieve · no evidence`, muted and not an error, because an empty answer is an answer. The state of the index, its size and its coverage sit in Settings, under Tools and packages, with a *Rebuild* button and the note that the index is derived from the library and the ledger, so rebuilding loses nothing. A separate admin view waits until there are embeddings to manage.
- **One tooltip.** A surface with `--shadow-float`, at most 280 px wide, opening below its anchor, on hover and on keyboard focus.
- **Notifications tell the truth about what is waiting.** The bell's badge counts only what *needs you* (a confirmation, a proposal waiting, a key to enter), never done or failed tasks. A notification's left bar is indigo for the agent's tasks, teal for the app's and the error colour for a failure. A needs-you row has no dismiss, only *Later*, because dismissing would hide something that is still unhandled. Toasts sit in the corner of the main area, never over the dock. A *done* toast closes by itself and a *failed* one stays until it is dismissed. The operating system's own notification appears only when the window is not focused. Running work lives in the **Tasks drawer**, with its progress and a cancel button, marked with the same bar colours.
- **Tracked changes in the editor.** The editor holds the `.tex` as it is on disk. A person's insertion is in the file and is marked, underlined in the author's colour. A deletion is shown as a struck widget, so it is not document text and cannot be selected or edited. The agent's proposal is an indigo ghost (dashed, with the sparkle and *Accept / Reject*) that is **not in the file until a person accepts it**.
- **Agent activity and its two session kinds.** The agent is the first entry of the activity bar. The conversation fills the main area and the side panel lists the sessions grouped by kind. The kind, *research* or *code*, is a neutral badge, never a colour. A **grounding chip** says whether the project's knowledge is on, and opens a popover with the tools behind it. A code session has read-only access to the project's knowledge: it cannot write to the ledger, the library or the notes, and what it wants recorded becomes a proposal. Indigo marks what the agent wrote or is doing, and teal marks the person's actions.
- **One agent in the UI.** The trace shows the work, not which internal agent does it ("Literature search · background", "Independent review · 2 reviewers", "Writing and testing code"). Which model did what is in the run's detail view. Settings name kinds of work, never agents.
- **Discovery modes keep detail out of the way.** Each mode shows one input and one primary action. Options, stages and the reasons behind a verdict open on demand, from a popover, a disclosure or the dock, and are never all on screen at once.
- **Round nodes only in data graphs.** Categories are told apart by series colour, legend label and position, never by squashed or mixed shapes.
- **Themes on the keyword map are hubs.** A *Theme links* switch (on when the project has themes) draws each theme that has a keyword in view as a small teal rounded square labelled with its name, the only non-round node in a data graph: the theme is the app's own structure, not a category, so teal and a second shape are allowed here and nowhere else. A keyword or preferred term hangs from the hub of each theme that lists it in its own Includes (never inherited) by a thin dotted teal line, and a child theme's hub hangs from its parent's hub by a dash-dot teal line. Keyword–keyword lines stay co-occurrence only, so a pair never has two lines, and a parent's keywords never link to its children's. Hubs are not keywords: they stay out of the keyword counts. A selected or focused hub or line is drawn in `--ink`, heavier, and the other lines fade. Hubs and lines are derived from the taxonomy on every draw and never stored.
- **Labels on data graphs.** The selected item is always labelled. Of the others, those that are large or adjacent to the selection are labelled too, and the rest show their label on hover, so a dense graph stays readable.

## Side panel counts

The Library side panel is one component (`mockups/library-sidepanel.js`, the app's `LibrarySwitcher`), drawn the same in every Library view; only the current row changes.

- **A row's number counts what the row opens**, in `.badge-count`: sources in a library or document kind, keywords, themes, results of a saved search. Never a version, a state or a date.
- **Only what waits for a person uses the teal chip**: proposals in the review queue, new results of a saved search. The chip's title says what waits.
- **Nothing is shown when a count is unknown**; a zero is shown as 0.

## Tables

Every list table looks the same, wherever it is. The reference is the Library's references table.

- **Rows:** 34 px for a one-line row. A row that carries a second line of metadata is 48 px; nothing in between.
- **The identity column** (the title, the keyword, the library, the claim) is IBM Plex Sans 13 px, weight 500, in ink, and teal when the row is selected. Other cells are 13 px regular; metadata inside a cell is 12 px muted.
- **A file has the icon of its kind**, in the kind's own colours (owner, 2026-12-25: *"usar algo como vscode-icons que agrega un icono para cada tipo de archivos"*): in the tree, the tabs, the search in files, the side panel of Analysis and the files given to the agent. The drawings are the ones of Material Icon Theme, under the MIT licence; the ones of vscode-icons are CC BY-SA, which asks more of a public repository. They live in [`mockups/file-icons/`](mockups/file-icons/) and the application draws the same files; the table of kinds is in `mockups/file-icons.js` and in `ui/FileIcon.tsx`. Maps and the data of a chart, which only this application has, keep their line icon. The colour says nothing by itself: the name of the file is always beside it.
- **A leading icon** goes before the identity text when it tells kinds of row apart (a preferred term and a keyword, a folder and a file). It is 16 px, muted, teal when the row is selected, and keeps the row at its height.
- **Header:** 12 px semibold, muted, sticky, on the paper colour.
- **Padding:** 8 px at the cell edges in a table that fills a pane (`.table-scroll`), 16 px in a table inside a card (`.tbl`).
- **Numbers** are right-aligned in tabular figures. Selection is the teal soft row with a 3 px teal bar on the first cell; hover is the sunken colour.
- **One stylesheet.** The table style lives only in the Table section of [`mockups/mockup.css`](mockups/mockup.css): `.table`, `.table.is-two-line`, `.cell-title`, `.cell-lead` (leading icon, title and inline meta), `.cell-meta`, `tr.is-child`, `tr.is-group` (a group heading row), `tr.is-expand` (a row that expands under its parent), `.is-wrap` (a cell or table whose text may wrap instead of being cut) and the `.tbl` and `.table-scroll` wrappers. A page never sets its own row height, cell font, weight, header or padding; what it needs and the shared classes lack is added there, once.
- **Not list tables:** data grids (a CSV, a notebook output, a table inside a PDF or the reader) and chart tables (bibliometrics, the taxonomy heatmap) follow their data, not this rule.

## Workbench layout

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ ◆ Kinquiria        project ▾          ⌘K  Search everything      env ● lock │ title bar 38px
├──┬──────────────┬───────────────────────────────────────┬────────────────────┤
│▣ │ Side panel   │ Tabs                                   │ Dock: Agent│Review │
│  │ (activity's  │ ┌──────────────────┬─────────────────┐ │      │Claim       │
│◫ │  tree/list)  │ │ main.tex         │ PDF preview     │ │                    │
│  │              │ │ (source)         │ (synced)        │ │  agent thread,     │
│⧉ │              │ │                  │                 │ │  or review cards,  │
│  │              │ └──────────────────┴─────────────────┘ │  or claim detail   │
├──┴──────────────┴───────────────────────────────────────┴────────────────────┤
│ build ✓ 2.1s · 3 grammar · kernel py-base idle · env base a1b2c3d4 · 🔒 Sandboxed│ status 24px
└──────────────────────────────────────────────────────────────────────────────┘
```

- **Activity bar** (48 px, left): Agent, Files, Library, Notes, Analysis, Claims; Settings at the bottom (ADR-0075). Icons only; the name is the tooltip and the accessible name, and *Settings > Appearance* can show it under the icon (76 px). Each item is a link, and the active one is marked with a teal bar and `aria-current`.
- **Side panel** (resizable, 240–320 px): the tree or list of the active activity.
- **Main area:** tabs and splits. A manuscript opens as source and PDF side by side by default, a notebook full width.
- **Dock** (right, resizable, 340–800 px, 480 px by default so the five tabs of the reader fit): **Agent** and **Details** (what is selected), **Review** when there is something to review, and at most one tool tab of the view. The agent is always one click away from any view, and the agent's progress is visible even when another tab is in front. The Agent tab's selection indicator is indigo; every other tab's is teal.
- **Status bar:** what is running and what is wrong, each clickable. What is normal is not shown.
- **Command palette** (⌘K / Ctrl-K): files, claims, references, actions and agent prompts in one search.
- **Theme:** System, Light or Dark, chosen from the title bar and remembered. System follows the operating system.

### Start screen of an empty project

The dock is hidden, and the agent sits in the centre instead.

1. **The project name**, with a rename button, and its path.
2. **The agent composer.** It is the one large indigo-accented element on the screen, with the promise under it: *the agent plans first and asks before it imports, edits or runs anything.*
3. **Example questions.** They are filtered by discipline (engineering, life sciences, chemistry and materials, physical and earth sciences, social sciences). Each question names the workflow it starts, and clicking one fills the composer so it can be edited.
4. **Six workflows**, with teal actions because they are app actions:
   - review the literature;
   - import references;
   - read a paper closely;
   - analyze data;
   - write a manuscript;
   - reproduce a result.

The side panel shows a drop zone for PDFs, data and `.bib` files. On first run the status bar says whether pixi, the tool that creates notebook environments, is found. Nothing is downloaded until a notebook asks for its environment.

### Modals

One style for every modal (owner rule, L119), shared as `.dialog-close` and `.scrim` in `mockups/mockup.css` and shown in `styleguide.html`.

- **Close is a corner icon button.** Top-right of the dialog, like a normal window: an icon-only `btn btn-ghost btn-icon btn-sm dialog-close` with the x icon, accessible name and title "Close", and no visible text. It is the only way to dismiss a modal besides the modal's own decision buttons.
- **The scrim is soft.** A light tint of the ink token (14 %) with a 2 px blur, so the page behind stays readable.
- **Three widths, and no dialog has one of its own.** `--dialog-ask` for a question with its answers, `--dialog-form` for a form, `--dialog-wide` to choose from a list, compare or edit a whole record. They grow with the window: most people work with it maximized. They are set in `mockup.css`; a page only says which one it takes.

- **Never a text "Close" button, never Esc.** A modal is not dismissed by the Escape key and says nothing about Esc. Tab stays inside the dialog and focus returns to the opener.
- **Cancel stays** on dialogs that ask for a decision: it declines a pending action, which is not the same as closing. An informational dialog has the corner button only.
- Menus and popovers are not modals: Escape still closes them.

## Context menus

This is a desktop app, so every object answers a right-click (and the keyboard Menu key / Shift+F10).

**Rules**

- **Native menus.** The app opens them with Electron's `Menu.popup`, so they look, scroll and read like the platform's own. The mockups imitate them with `.menu`.
- **Same order everywhere:**
  1. the object's primary action (Open, Edit…);
  2. the clipboard;
  3. what the object is linked to (claims, sources, notes);
  4. Review and Notes;
  5. Ask the agent;
  6. destructive actions last, after a separator.
- **Shortcuts are shown right-aligned** and are the same as in the main menu.
- **Items that do not apply are hidden, not greyed,** unless greying explains something. For example, "Promote draft — needs a person" is greyed with a tooltip.
- **The agent's items** carry the sparkle icon. They are always grouped under one *Ask the agent* submenu, never mixed with the person's own actions.
- **Destructive actions** say what they do: "Retract source…", "Delete note…". Changes to the record open the confirmation dialog, never act directly.
- **Multi-selection** shows only the actions that apply to every selected item, with the count in the first item ("Open 3 references").
- **At most two levels** of submenu.

**Menus by surface**

| Surface | Primary and specific items |
| --- | --- |
| LaTeX editor | See ADR-0013 decision 5. The items depend on what is under the cursor: selection, grammar finding, `\cite`, `\ref`/`\label`, `\gsval`, Insert |
| File tree | Open, Open to the side, Reveal in file manager, Copy path; New file / folder; Rename, Duplicate; Add to notebook / Open in data viewer (data files); Ask the agent ▸ Summarise / Profile data; Delete… |
| Library reference | Open details, Open PDF, Open DOI; Copy citation ▸ BibTeX / formatted / key; Add to collection ▸; New note on it; Find citing / cited; Claims using it; Ask the agent ▸ Summarise / Check relevance / Find related; Remove from library… |
| PDF reader, selection | Copy, Copy with locator; Highlight; Add note; Use as evidence for…; Extract table (on a table region); Ask the agent ▸ Explain / Check against claim |
| Note (in a list or open) | Open, Open in map; Copy link `[[…]]`; Show backlinks; Turn into draft claim… (needs a person to promote); Ask the agent ▸ Summarise / Find related; Delete note… |
| Map node / edge / canvas | Node: Open, Edit, Change kind ▸, Group, Bring forward. Edge: Label…, Reverse, Delete. Canvas: Add note here, Add reference…, Add claim…, Paste. Ask the agent ▸ Suggest connections |
| Claim chip or ledger row | Open claim; Show evidence; Run checks ▸ (per dimension); Copy id; Open review findings; on a draft: Promote draft… (person, confirmation) and Discard draft…; on a promoted claim: Retract… (person, confirmation) |
| Notebook cell / output | Run, Run above, Run below; Clear output; Keep output as artifact; Link output to claim…; Copy as image / data; Ask the agent ▸ Explain / Fix error |
| Agent message / tool call | Copy text; Copy as Markdown; Open result; Show what it read (ADR-0014); Retry from here; Report a problem |
| Review card | Reply, Resolve, Go to anchor; Re-anchor… (when orphaned); Copy link; Delete (own comments only) |
| A field, or a text that is selected, where the view has no menu of its own | The right words for a misspelled one and Add to dictionary; Cut, Copy, Paste; Select all ([ADR-0109](../decisions/0109-what-a-person-already-knows-is-not-changed.md) item 10) |
| Editor tab | Close, Close others, Close to the right; Split right / down; Reveal in file tree; Copy path |

## Desktop behaviour

This is a desktop application, not a web page. Three rules apply to every screen and every mockup, and are written once in `mockups/mockup.css`:

- **Selection.** Only text a person reads or edits can be selected: fields, the editor, messages, rendered notes and documents, outputs, quotes, code. Controls, labels, trees, tabs, menus and every other piece of chrome cannot, even when they sit inside selectable content. `tests/ui/src/selection.spec.ts` audits every mockup and every view.
- **Pointer.** Anything that can be clicked shows the pointer cursor; what cannot be clicked now (disabled, `aria-disabled`) keeps the arrow, it does not announce itself with another cursor; text fields show the text cursor; the rest keeps the arrow.
- **Launch.** The app opens on the Welcome screen and opens nothing by itself, however it was used last time ([ADR-0037](../decisions/0037-launch-shows-welcome-and-never-reopens-the-last-project.md)). Welcome lists the recent projects, the last one used first. The history lives in one place, the data folder (`~/.kinquiria/projects.json`), and does not depend on how the app was started. Opening a project shows a compact card with its name, one progress bar and the stage in hand (`startup.html#loading`); the project list in a dialog (`startup.html#selector`) belongs to switching projects.

## Accessibility

- Body, muted and state text meet WCAG 2.2 AA (4.5:1) on paper, surface and sunken in both themes, checked with the WCAG formula when the tokens were set. The one exception is faint ink in the light theme, which reaches 4.2:1 on sunken, so faint ink is never placed on sunken. State colours always come with an icon or a label.
- Every action is reachable by keyboard, and focus is a visible 2 px teal ring.
- The UI scale can be raised in steps from 90 % to 150 % without breaking the layout.

## Mockups

[`mockups/index.html`](mockups/index.html) lists every page with a line of description, grouped as Start, Agent, Write, Read and cite, Vocabulary, Think, Analyze, Record, Background work, Settings and Design system. The pages are static HTML and CSS with no framework, and they link to each other through the activity bar. The name and the mark in them are provisional.
