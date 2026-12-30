# ADR-0056 — The PDF reader, and annotations as anchored notes in the project

**Date:** 2026-11-02
**Status:** Accepted, partly implemented (2026-12-10, acceptance review). History: Proposed (the maintainer's request: the reader is the next big piece after the library, and annotation is required from the first version)
**Implementation:** phase A (server) and phase B (the Reader view at `#/reader`) are built. Phase C (Open PDF from the reference detail and from each Documents-to-review row) came later (next line).
**Implementation (2026-12-10):** phase C is partly built: Open PDF from a row of Documents to review (`views/library/ImportsInbox.tsx`); from the reference detail it was not checked. Annotations are written to `.kinquiria/notes/` (`packages/library/src/annotations.ts`).
**Implementation (2026-12-24):** a note that a manuscript names by its id (`\kqcite{R-3c4d5e6f}`) counts as used: deleting it is refused with the list of its uses, as for maps, notes and claims (`packages/workbench-server/src/reference-uses.ts`).
**Implementation (2026-12-26):** what is selected, copied, quoted and found in the reader is the text of the page as [ADR-0006](0006-structural-locators.md) amends it on that date: with the signs that the page shows, and without the space of a line that ends in a hyphen or a slash. An older quote is placed again by either form (`pdf/anchor.ts`, `page-work.ts`).
**Implementation (2026-12-30):** *Use as evidence for…*, the claims and the agent of the reader are built. Where decisions 9 and 16 say that they are drawn and off, they describe the first version; what is not built is not drawn since [ADR-0075](0075-a-simpler-shell-and-nothing-dead-on-screen.md).
**Supersedes:** — (it fills in what ADR-0013 decisions 8 and 11 leave open for the PDF viewer)
**Related:** [ADR-0006](0006-structural-locators.md) (locators are W3C selectors); [ADR-0013](0013-desktop-workbench.md) decision 8 (anchored notes) and decision 11 (viewers); [ADR-0030](0030-one-notes-space-tagged-by-vocabulary-and-free-tags.md) (one notes space); [ADR-0033](0033-map-and-notebook-agent-proposals-claims-and-backlinks-not-built.md) (claims and evidence links not built); [ADR-0034](0034-manuscript-review-comments-claims-and-pdf-preview-not-built.md) (draw what has no method as unavailable)

## Context

`reader.html` draws a PDF page, a toolbar (page, zoom, Highlight and Note tools, Extract table, find), a *Selected passage* popover with *Use as evidence for…* and *Add note*, a side panel with the reference, an outline and *Notes on this source*, a dock (Agent, Review, Claim) and a status line. Before this ADR the server returned a PDF's size and hash only (ADR-0013 decision 11 "not built") and kept no annotation anywhere.

Already decided and followed here:

- A note is a Markdown file under `notes/` with YAML front matter, whoever or whatever produced it; a PDF highlight is an anchored note with an optional empty body, not a second annotation format (ADR-0013 decision 8; ADR-0030 decision 1).
- A locator is an address into an exact asset revision, in W3C selectors: `FragmentSelector` `page=N&viewrect=…`, `TextQuoteSelector` with `exact`, `prefix`, `suffix`; `TextPositionSelector` only with the identity of the text representation it indexes (ADR-0006).
- An anchor that cannot be placed again is shown as orphaned, never dropped (ADR-0013 decision 7).
- Nothing in the app depends on a model or the network (ADR-0013 decision 20); the Content-Security-Policy of the renderer is `default-src 'self'; script-src 'self'; …` (`index.html`).

## Decision

1. **An annotation is an anchored note: one Markdown file in the project's `notes/`.** The file is `notes/<source-slug>-p<page>-<id>.md`, with this front matter, every value on one line so that any YAML reader and the harness's note index read it:

   ```yaml
   ---
   id: A-1f3c9a07
   kind: note            # highlight | note
   author: person
   created: 2026-11-02T10:15:00.000Z
   updated: 2026-11-02T10:15:00.000Z
   ref: thesis:S-0001    # the library reference the PDF belongs to, or…
   file: papers/x.pdf    # …the project file, one of the two
   anchor: {"asset":"sha256:…","page":3,"selectors":[…],"rects":[[x,y,w,h]]}
   ---
   > the quoted passage

   what the person wrote
   ```

   Annotations belong to the person's project, never to the shared library: a library shared by two projects does not carry one person's marks. The body is the person's text; the `>` block repeats the quote for the reader of the file and is regenerated from the anchor. **Highlight versus note:** a note is a highlight with text; a highlight has an empty body. A highlight becomes a note by adding text, and a note whose text is cleared stays a note (the person deletes it to remove it).
2. **The anchor** is `{asset, page, selectors, rects}`:
   - `asset` is the `sha256:` hash of the exact bytes the person was reading.
   - `selectors` holds the `FragmentSelector` (`conformsTo` RFC 3778, `page=N&viewrect=x,y,w,h` of the union of the rectangles) and the `TextQuoteSelector` (`exact`, `prefix`, `suffix`, 32 characters of context each side). No `TextPositionSelector` is written: this build keeps no extracted-text identity that a position could be tied to (ADR-0006).
   - `rects` are the drawn rectangles, in PDF points at scale 1, origin at the top left of the page as displayed, one per line of the selection. They let a highlight be drawn on a PDF with no text layer (decision 7) and are an optimisation: the page and the quote are the locator.
3. **Re-anchoring.** The server lists the annotations of a PDF: those whose `ref` or `file` names it, and those whose `asset` equals the open bytes. Each carries `current`, true when its `asset` equals the hash of the bytes now open. A current annotation is drawn from its rectangles. A non-current one (the file was replaced) is searched by the reader in the new text: the quote with its prefix and suffix on the recorded page first, then on any page. Found on the same page: *moved*; found elsewhere: *moved to page N*; not found: *unresolved*. All three are listed in *Notes on this source* with their words and never drawn silently or dropped, and the file keeps its old anchor until the person re-saves it from the new position. The search is a pure function (`reanchor`), unit-tested.
4. **Colours are never the only signal.** A person's highlight is one of five colours (decision 15) with a 1.5 px bottom rule in a darker shade of its own colour (`hl-person`); the active one has a `--primary` outline. A note adds a margin marker with the sticky-note icon at the end of the passage and its row in the Reference tab says "Note" in words. The agent's colour (`--agent`, dashed) is reserved for the agent's suggestions, which this ADR does not build (decision 9). No other colours are offered, because the mockup has none.
5. **Where the bytes come from, and how they travel.**
   - `reader.open` takes a library reference (`qualifiedRef`; with `byteHash` when it holds several PDFs) or a project file (`path`). A reference resolves to its newest PDF asset on the project's resolution path; a path goes through the harness's `workspacePath`, the same confinement as `files.read` (inside the project or a trusted library root; a symlink anywhere on the path is refused). Anything that is not a PDF by its `%PDF-` header is refused in words. It answers `{handle, byteHash, bytes, name, title?}`.
   - `reader.read` takes `{handle, offset, length}` and answers one base64 chunk, at most 4 MiB. The server keeps at most 16 open handles; a handle remembers the file's size and modification time and a read after a change is refused ("the file changed; open it again"), so a reader never mixes two revisions.
   - **Why range reads rather than one answer:** the local channel is JSON over HTTP or a message port; one base64 answer for a 50 MB PDF is a 67 MB string that is built, parsed and held twice. pdf.js reads a PDF by ranges (`PDFDataRangeTransport`), so a 60 MB file opens after the first chunk and a page is fetched on demand. Measured on the test fixture only (a 1-page file); the 50 MB case is covered by a server test that reads a 52 MB sparse file in chunks and checks the bytes, not by timing.
   - **pdf.js** (`pdfjs-dist`, the version the harness already uses) is a dependency of the app; Vite bundles its worker as a same-origin module worker (`new Worker(new URL(...), { type: "module" })`), which `worker-src` falling back to `script-src 'self'` allows. The CSP is unchanged. The renderer loads no font, wasm or CMap from outside: standard-font and CMap data are bundled by Vite as same-origin files. JPEG 2000 images need a WebAssembly decoder that `script-src 'self'` does not allow (`'wasm-unsafe-eval'` is not granted); such an image is drawn blank by pdf.js and its text layer still works. The CSP is not loosened for it.
6. **The text layer** is pdf.js's, absolutely positioned over a canvas. A selection in it becomes the anchor of decision 2: the quote from the selected text with its context taken from the page's text, the rectangles from the selection's client rectangles converted to page points. Search (the toolbar's find) runs over the text of all pages and steps through matches.
7. **A PDF with no text layer** (a scan) opens and can be read. The reader says so in words in the status line ("no text layer") and in the page's place a note: *This page has no text layer, so text cannot be selected or searched. Draw a region to annotate it.* Annotation is by region only: dragging on the page draws a rectangle; the annotation carries `rects` and a `FragmentSelector`, and no `TextQuoteSelector`. No OCR is run (it would need a model or a binary, and ADR-0013 decision 20 forbids a dependency on either for this).
8. **The selection popover** is the mockup's *Selected passage* panel: a *Highlight* tool saves at once on selection; the *Note* tool, or *Add note* in the popover, opens the Markdown editor and *Save* writes the note. *Cancel* and the close mark discard.
9. **Mockup elements that are drawn and not built, and why** (each present, `aria-disabled`, the reason in words, from `ui/Unavailable.tsx`):
   - **Extract table** (toolbar and the table region's own button): table extraction from a PDF has no procedure yet.
   - **Use as evidence for…** (popover) and the **Claim** dock panel with its checks and evidence: claims and evidence links are not built (ADR-0033).
   - **Agent** and **Review** dock panels beyond what exists: the dock keeps its three tabs; Agent and Review say that the reader's agent and review are not built.
   - **The agent's suggestion on the page** ("Agent suggests this as evidence"): no procedure produces suggestions on a PDF; the status line says `0 suggestions`.
   - **The outline** in the dock's Reference tab (decision 12) is read from the PDF's own bookmarks; a PDF with none says so. The mockup's sections "Figures" and "Tables" are not derivable without extraction and are unbuilt.
   - **Linked to a claim** and **Used in a map** icons in *Notes on this source*: no link store exists; they are not drawn on notes (they would be invented data).
10. **Keyboard.** Page up and page down (or the toolbar) change the page, `+` and `-` zoom, `Ctrl/⌘+F` focuses find, Enter and Shift+Enter step through matches, `Escape` closes the popover or the find, and each note row in the dock's Reference tab is focusable and opens its page on Enter.
11. **Events.** `annotations.changed` is emitted after every write; `files.changed` fires too, because the note is a file.
12. **The reader is a Library tab (maintainer request).** A PDF does not open a new environment: it opens as one more closeable tab of the Library's views strip, right after *Import*, with the file icon and the short name ("Okonkwo 2019") and a close mark. The Library side panel stays; the main area shows the reader's toolbar, the page and the *Selected passage* popover; the dock is Agent, Reference, Review and Claim, in the Library dock's order. What the reader's own side panel held (the reference's title and chips, *Outline*, *Notes on this source*) is the dock's **Reference** tab, because the Library already keeps a reference's details in that tab. Several PDFs are several tabs (one per target); the address (`#/reader?…`, unchanged) names the one shown and the others are kept in the tab's session storage, so a reload keeps them all. Closing the tab shown returns to the Library page the person came from; the Activity bar keeps Library highlighted. `reader.html` draws exactly this (the elements that changed are the *Library side panel*, the *Library views* tablist with the PDF tab, and the *Reference* dock tab).
13. **Reading first, and pages in one column (maintainer request).**
    - *Tools.* The toolbar's tool group is **Hand**, **Highlight**, **Note**. Hand (the hand icon, pressed by default) is the plain reading cursor: text can be selected and copied, and nothing is created and no panel opens. The person turns Highlight or Note on to annotate; pressing the active one again, or Escape, or `H`, returns to Hand. Highlight creates on selection, Note opens the *Selected passage* panel. Clicking an existing highlight still opens it to read or edit its note, in any tool. The tool and the status line survive page changes. No tool lists a shortcut, because the mockup lists none.
    - *Pages.* Every page is laid out one after another in the scrolling column, with a 12 px gap; the page number and "of N" are the page with most of its area in view, and typing a number, Next and Previous, an outline or note row and a search hit scroll to that page (smooth when it is near and motion is not reduced; at once when it is far or `prefers-reduced-motion` is set). Zoom keeps the page in view at the same place. Only the pages near the viewport (the ones in view and one on each side) are drawn, canvas and text layer; every other page is an empty slot of the right height, taken from the first page's size until the page itself reports its own. A PDF of 2000 pages is therefore 2000 empty slots, and a jump to page 1500 reads the ranges of pages 1499 to 1501 only.
    - *A selection across a page boundary* creates nothing: the anchor is per page (ADR-0006, decision 2), and the text layers of two pages are separate. The selection stays on screen to be copied; to annotate, select within one page.
14. **A note is read before it is edited (maintainer request).** Clicking an existing note, on its highlight or on its row in *Notes on this source*, in any tool, opens a floating read-only **note card** beside the highlight: a popover inside the page (so it scrolls with the highlight, and sits below the passage, never over it), closed by its own *Close note* mark, by Escape or by a click outside. It shows the page, the quoted passage, the note rendered as Markdown (`[[Target]]` drawn as the mockup's chip), the file it is saved in, and who wrote it and when. *Edit* turns it into the *Selected passage* editor (decision 9); *Cancel* and *Save* in that editor return to the card. *Delete…* asks inside the card before it removes the note's file. A highlight with no note opens the same card saying *No note on this highlight*, with *Add note* in place of *Edit*. The row of the note whose card is open says *Open*, and *Editing* while its editor is. Tags are not drawn: an annotation has none in the project (decision 1).
15. **Five highlight colours (maintainer request).** A person's highlight is yellow, green, blue, pink or orange; the colour is an optional `color` in the note's front matter and in the `annotations.*` records (`create`, `update`, and every listed annotation). Absent means yellow, so every note written before colours existed reads unchanged; a name outside the five is refused (`invalid_params`) on `create` and `update`, and is ignored when it is read from a file. The toolbar has a swatch button beside the tools: it opens the five and the one chosen is what new highlights and notes get (yellow at first, kept for the session). The note card and the editor have a *Colour* row of the same swatches: in the card a click changes the colour at once, with or without a note; in the editor it is saved with *Save*. Each swatch has its name as accessible name and title, the chosen one carries a check, and every highlight keeps its bottom rule and (for a note) its margin marker, so colour is never the only sign; the page's dark text has at least 10:1 against each fill. A row in *Notes on this source* shows the colour's dot beside its icon. The tokens are `--hl-<name>` and `--hl-<name>-rule` in `tokens.css`; they are the same in both themes because the page is white in both. The agent's suggestion keeps its indigo dashed look and claim and evidence marks keep their own, so none of the five stands for them; the outline's counts are numbers and carry no dot.
16. **The Selected passage panel keeps the evidence action, visible and off (maintainer request).** *Use as evidence for…* is its own button (aria-disabled) with its reason written beside it, *Needs claims, which are not built yet (ADR-0033)*; the two-button toggle is gone, since the note editor is already open in the panel and the *Add note* toggle did nothing. The panel is the header with the locator, the evidence row, the Markdown editor with its *Saved to* line, and Cancel and Save.

## Where the mockup and this decision differ

- The mockup's popover says `notes/okonkwo-2019.md`: one reading file per source. Decision 1 writes one file per annotation, because an anchored note has one anchor (ADR-0013 decision 8). The popover shows the real path of the file being written. This is a difference of data, not of structure.
- The mockup's reader opens on a hard-coded paper. The app shows the real PDF's pages; the parity comparison is of landmarks, roles and names, with the data differences (title, page count, the table region, the agent suggestion) in the allowlist.

### The PDF's own data

The mockup reads a hypothetical paper. The app shows the real PDF, so what comes from the file is data and not structure: the Reference tab's title, the outline tree's name, the PDF's tab name (the PDF's file name), the page headings, the table and its column headers on the page, and the page's own *Extract table* button and its position in the reading order. The toolbar's *Extract table* button is built and is compared.

### The reader is a tab of the Library

The PDF opens as a closeable tab next to Import inside the Library interface (maintainer request), so the app's status bar there carries the library's record count item (drawn in `library.html`); `reader.html`'s status bar draws the reader's own items only. This one chrome item is the difference.

### Note text

The mockup draws the note being written as static text. The app lets the person type it, in a textarea named *Note text* in the *Selected passage* popover. This is the one added control, and the popover's other controls are the mockup's.

### Checks and Evidence need a claim

The dock's *Checks* and *Evidence* regions are drawn with their lists. The lists hold a claim's checks and its evidence links; no claim is selected in the reader and no claim store exists yet (ADR-0033), so the regions are present and the lists are not drawn. Since decision 12 the mockup opens on the Reference tab and draws the Claim panel hidden, so the parity gate no longer compares Checks and Evidence; the app draws them as before.

### Figures, tables and formulas are annotated as objects (maintainer, 2026-11-03)

Highlight and Note read the page's detected objects, not only its text. The local reader engine (`lowfi-reader`, and a GROBID structure when the source has one) gives each figure, table and formula a box in the same points-at-scale-1 system as an annotation's rects; the server gives them as `reader.objects` for an open PDF, cached by file hash, and never invents a box. While Highlight or Note is on:

- over text, the cursor is the text cursor and a drag selects text;
- over a detected object, the cursor is a cross and the object's box is outlined with its kind (Figure, Table, Formula, Image); a click selects the whole object. Highlight makes the highlight at once; Note opens the *Selected passage* panel. The annotation is a region (rects with no quote), as decision 7 already stores one;
- where an object is not detected (or the local engine does not serve it: formulas need GROBID), the **Area** tool draws a box by hand on any page.

The dock opens at 480 px so that its five tabs (Agent, Reference, Annotations, Review, Claim) fit; it still resizes between 340 and 800 px.

### Hand moves the page, Select selects text (maintainer, 2026-11-03)

*Changed on 2026-12-29 by decision 7 of ADR-0109: Select is the default, and Escape returns to it.*

The reading tools are separate. **Hand** (the default) is the open hand: dragging the page scrolls it both ways, the cursor is a hand and a closed hand while dragging, and no text is selected; a drag never counts as a click on a highlight or a note. **Select** is the text cursor: dragging selects text to copy, to ask about, or to open the right-click menu on; it creates nothing. **Highlight**, **Note** and **Area** annotate as before. Escape and H return to Hand.

### A note's tags (maintainer, 2026-11-03)

A note made in the reader takes tags as ADR-0030 decisions 2 to 5 describe: one text field, free text, with the tags already used on notes, the project's keywords and all the themes of its library taxonomy suggested while typing. A tag spelled like a keyword or a theme is shown as a vocabulary tag, anything else is free; both are stored as the text in the note's front matter (`tags`). The field is one component (`NoteTags`), used by every place that makes a note.

## Consequences

- Highlights and notes are plain files that outlive the app, appear in the Notes view and the harness's note index with no further work, and can be edited by hand.
- Deleting an annotation deletes its file; the project's own version control is its history. This is not append-only; the cost of an append-only log (a second store beside the notes) was refused under ADR-0030 decision 1.
- Editing a note's text in another editor is read back as the new text; editing its `anchor` line by hand can make it *unresolved*, which is shown, not hidden.
- The renderer grows by pdf.js (about 1 MB of script, loaded only when the Reader opens).

## Reconsideration triggers

- A PDF of more than 100 MB or a slow disk makes a page late: add a cache of chunks or a streaming channel.
- Many annotations per source (several hundred) make listing slow: add a derived index (ADR-0013 decision 8 already allows one).
- The maintainer draws the reading-file-per-source flow as a requirement: change decision 1 to append blocks to one file with an anchor per block.

## Amendment: acceptance review (2026-12-10)

**Accepted.** Corrections: the notes folder is `.kinquiria/notes/` (ADR-0067), not the project's `notes/`. "The CSP is unchanged" is not exact: the renderer's policy has `style-src 'self' 'unsafe-inline'`. The timing on a 50 MB file is still not measured.

**Corrected (2026-12-10, the same day):** this review first said that an annotation's front matter (`ref`, `file`) disagreed with ADR-0063 decision 11 (`reference: R-<id>`), and the maintainer was asked to choose. The question was wrong. ADR-0063's own amendment of 2026-11-04 ("a note and a reference are one model") replaced decision 11: the note's front matter is the reference, and no `reference:` key exists. `packages/library/src/annotations.ts` already writes that form through `formatNote`, with the source and the file inside `anchor.target`. There is nothing to change and nothing to migrate.

**Changes to the decision, to build:**
1. Deleting an annotation that a manuscript, a map or a claim uses is refused with the list of uses, as ADR-0058 does for a reference.
2. Re-anchoring by quote: when the quote is found more than once, or far from its old position, the result is "needs review", not "moved" (ADR-0006, amendment of this date). **Built 2026-12-10** in `packages/library/src/annotations.ts` (`reanchor` answers `needs-review` with its reason; far is more than `REANCHOR_MAX_PAGE_SHIFT` = 3 pages, since an annotation keeps no position inside a page). Not built: the reader draws nothing for that state yet (`views/reader/ReaderAnnotations.tsx`); it needs a mockup.
3. After a PDF is replaced, the reader says how many annotations are not current and offers to re-anchor them together.

Accepted here means the design intent is accepted (README of this folder). By the maintainer's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.

## Note 2026-12-23: the Ledger page

The first half of decision 9 is built: `ledger.html` is a page of the application, read only. `packages/ledger/src/claims.ts` reads the claims, `ledger.claims` and `ledger.claim` serve them from the ledger of every library on the project's path, and `ledger.changed` says when one changed, also when a library gets its first ledger. The reader's Claim, Checks and Evidence tabs and the Review and Claim tabs of the other docks are not built. Decisions, each reversible:

- **What the ledger's model does not have.** A draft is a staged file with one evidence link and one locator check, so it has no revisions beyond the first and no findings: the findings the mockup draws on draft C-019 are drawn on admitted claims. A claim is never "retracted" (only a source is) and is not bound to a chapter, so those two saved views are drawn unavailable.
- **What is drawn unavailable, with its reason:** promoting a draft (Cancel and Confirm), the options of a claim, saving the filters as a view, listing sources, runs and artifacts, and the Agent and Review tabs of the dock.
- **Sort** goes from id to last check to revision with each press, as the Files table does.
- **The mockup changed in one place:** the accessible name of the kind chip is now "Kind: claims, remove this filter". The old one did not hold the words the chip shows (axe `label-content-name-mismatch`).

## Amendment: evidence and comments of a person (2026-12-24)

Built: a person puts a passage behind a claim, for it, against it or only mentioning it, from Claims, from the reader and from a note, and accepts their own draft.

- **Evidence is made from a note.** A highlight or a note on a passage of a library reference already holds the file, the page and the words. The server builds the locator from it, never the page, and the evidence keeps the id of the note. A free note, or one on a file that no library has, cannot be evidence: it has no address in a source (ADR-0006).
- **A draft may hold several pieces of evidence.** Each is looked for in the text when it is added, and what was found is recorded, also when it is nothing. The draft is accepted only when every one was found in the current version of its source. One that was not found has to be removed.
- **An accepted claim takes only a passage that was found**, in one transaction with its check. Nothing is removed from it.
- **A note that a claim uses is not deleted** (the change of 2026-12-10, point 1, for claims).
- **Comments are not records of the ledger.** They are lines added to `comments/<claim>.jsonl` beside it: open, answered, closed, and open again. A failed check is still drawn among them, and only another check closes it.
- **A reference of a library has its kind in the index.** Its file does not name one, so no claim could rest on it; the index now takes the kind from the event that made it.

## Amendment: a quick reader, its contents in sight, and figures that are not text (2026-12-24)

**Accepted** (maintainer, 2026-12-24: the reader "is extremely slow, the table of contents is missing, and I do not see the tool to add notes to figures or tables; it should not work as the notes on text do").

**What was measured**, on papers of 13 and 24 pages with real figures: going to another page took 2 to 12 s, with the interface stopped for up to 6 s at a time; the search for figures took 7 to 16 s of the server's own thread, and was done again every time a PDF was opened; 27 of the 28 "tables" it found in one paper were equations and lines of text.

1. **The contents are a panel of the reader**, at the left of the pages, not a fold in the dock's Notes tab (this replaces the outline of decisions 9 and 12). *Contents*, the first button of the toolbar, opens and closes it. It is open when the reader has room for it (760 px), and over the pages when it has not. It holds the PDF's own bookmarks; when it has none, the headings read from its text; then its figures and its tables by name. A row goes to the place, not only to the page. A person's choice to close it is kept on the computer.
2. **Text tools are for text.** Select, Highlight and Note go over the words, and no longer take a figure (this replaces "Figures, tables and formulas are annotated as objects", 2026-11-03).
3. **A figure, a table or an equation is a thing of its own.** With the hand, pointing at one names it and a click takes all of it. The **Figure** tool, always in the toolbar, frames every one on the page; a click takes one and a drag draws a box round what was not found (it replaces the Area tool, which was hidden until chosen from a menu). What is taken has a frame with four corners to adjust it, and its own bar: *Note*, *Mark*, *Evidence…*, *Ask the agent*, and *Copy the picture* and *Copy with citation* under "…".
4. **A note on a figure shows the figure.** Its form, its card and its row in the list have the picture in place of a quote, and are named by it ("Figure 5 · p. 3"). On the page, the mark is a frame in the note's colour, not a wash over the picture. The file of the note does not change: a page and a box, as decision 7 stores one; the name comes from the figure that is there.
5. **What counts as a table or a figure.** A table is one that has a caption ("Table 2") near it; its box takes in the caption and the head. A figure is named by the caption under it, and pictures under one caption are one figure. Logos, and the picture of a whole scanned page, are not figures. What is not found is boxed by hand.
6. **How it is quick.** The page in view is drawn before anything else is asked of the PDF; pages read last keep their picture; the zoom stretches the page at once and draws it again when it rests; the words are laid out once, apart from the document. Figures are looked for on a thread of their own, after the first page is on screen, and what was found is kept on the computer by the hash of the PDF (`cache/pdf` in the data folder), so the next opening does not look again.

The bar's "…" takes what is printed out of the page: *Extract data…* is ADR-0082's, and *Extract table…* and *Extract equation…* are the 2026-12-24 amendment of ADR-0004.

## Amendment: the text of a scan (2026-12-26)

A PDF with no text could only have areas marked on it, and nothing found it by its content. Its text can now be read from the pictures of its pages.

**What was measured** (Tesseract, as liteparse 2.17.0 brings it, with the data `tessdata_fast` 4.1.0, no network): 1.3 to 4 seconds a page, about 250 MB of memory, and the application never waits more than 15 ms. On scans of papers of 1882, 1900 and 1922 the prose is nearly right, also at 150 dpi and turned by 1.2 degrees. On pages whose text is known, 1 to 7 % of the words of the prose are missed, and 13 to 45 % of the numbers: superscripts, fractions and tables. Formulas are lost. The program is as sure of what it reads wrong as of the rest (0.91 to 0.96), so its own confidence does not warn a person.

1. **Only when a person asks.** The notice over a scan offers *Read its text…*, which asks for the language. Nothing is read, or fetched, by itself.
2. **It is read on this computer.** The program is already part of the application. The data of a language (1 to 6 MB) are fetched from GitHub the first time, after saying so, with their size and checksum pinned; ten languages are offered.
3. **The text says where it comes from.** The reader says so each time the PDF is opened, and what the agent finds in it names the program that read it, with the warning to check numbers and formulas on the page.
4. **It is a file derived from the PDF** (`pdf-ocr@1`), kept in the library with the program, the data and the language, so the reference can be searched like any other. For a PDF of the project, or of a library that cannot be written, it is kept in `.kinquiria/reader/scans`.
5. **In the reader it is text like any other:** it is selected, found, highlighted, noted and quoted with the same code, which takes the lines that were read as the text of the page.

**Not covered:** a PDF where only some pages are scans, formulas, and tables. A narrow column at the side of the page can come out mixed with the text beside it.

## Amendment: one reader, also in Files (2026-12-27)

A PDF opened from Files was drawn by a viewer of its own, which only showed the pages and had a button to go to the reader. There were two viewers of the same file, and the one a person met first could not mark, find or note. There is one now (`views/reader/Reader.tsx`), and two pages that show it:

- **the Library**, as a tab of its own, for a reference, a document that waits for a library, or a PDF that a link names (`ReaderShell`);
- **Files**, as the viewer of a PDF, in the tab of the file (`FileReader`). The person stays among their files. *Details* and *Agent* are those of every file, and the notes are a tab more of the dock, which is the one a PDF opens on. *Open in the reader* is gone, because it is already the reader.

The notes are the same in both, since they are kept by the fingerprint of the file. The one exception is the PDF beside a manuscript: it is what the build made, changes with each build, and is there to be seen next to its text. It draws its pages with the same code (`pdf/ReaderPages`) and has no notes.
