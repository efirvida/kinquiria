# ADR-0071 — The manuscript builds by itself when the person stops writing, and PDF pages follow the theme without touching figures

**Date:** 2026-12-10
**Status:** Accepted (intent; the maintainer's request of 2026-12-10; decisions 3 to 7 and 10 to 14 were filled in afterwards and can be reversed by the maintainer)
**Implementation:** built 2026-12-24: the build after a pause with its switch, and pages of a PDF that follow the theme (*PDF pages* in Appearance). The dark page was measured on documents made for it (figures under "How it is to be built"), not on many real papers.
**Amends:** [ADR-0068](0068-manuscript-preprocessor-makes-references-usable-in-latex.md) (when a build starts), [ADR-0056](0056-pdf-reader-and-annotations.md) (how a page is drawn), [ADR-0065](0065-appearance-editor-colour-schemes-and-text-size.md) (one more appearance setting)
**Related:** [ADR-0051](0051-a-notebook-is-saved-by-hand-or-by-each-run.md), [ADR-0060](0060-project-files-open-in-one-viewer-per-type-and-are-editable.md)

## Context

The maintainer, 2026-12-10: *"el manuscrito me gustaría que tuviera un switch por defecto activo de autocompilación que detecte cuando no se esté escribiendo activamente y recompile el PDF. La vista PDF debe tener también modo oscuro, solo textos y fondos, no se debe invertir las imágenes o gráficos."*

Today a build starts only from the Build button, and the PDF pane draws white pages in the dark theme. A person who writes for an hour in the dark theme looks at a stale, bright page.

Two facts decide most of what follows. The build reads the files on disk, and the preprocessor (ADR-0068) reads the project, so a build of text that is not saved would be a build of something that exists nowhere. And in a PDF a plot drawn with lines is made of the same operations as text and table rules, so "recolour text, leave figures" cannot be done by inverting the page.

## Decision

### The manuscript builds by itself

1. **A switch, on by default.** "Build automatically" is drawn with the Build control. It is a setting of the project (`manuscript.autoBuild`, default `true`), because it belongs with the engine and the language of the manuscript.
2. **It waits until the person stops.** A build starts when the manuscript has changed since the last build started and no edit was made in any of its files for a quiet time (default 3 s, a setting within a stated range). Typing never starts a build and never is slowed by one.
3. **It saves first.** The quiet time first saves every unsaved file of the manuscript, by the ordinary save: at the revision that was read, and a file changed on disk is the conflict card and no build. This is the rule of ADR-0051 for a notebook run. The PDF therefore always shows what is on disk. With the switch on, the manuscript's files are in effect saved a few seconds after each pause; the switch's text says so.
4. **One build at a time, and none is lost.** An edit made while a build runs is built once after it ends and the person is quiet again. A running build is not cancelled.
5. **A failed build does not interrupt.** It does not open the Build tab or move the focus. The status item says it failed; the pane keeps the last PDF that built and says it is older than the text. It is tried again only after the next edit, never in a loop.
6. **The pane keeps its place.** A new PDF replaces the old one at the same page and scroll position, with no blank frame between them.
7. **When it does nothing.** No TeX environment (the unavailable state stays as it is), a project that cannot be written to, a file with a conflict. A part of a manuscript builds the manuscript it belongs to. A change made by accepting a proposal of the agent counts as an edit.
8. **By hand stays.** The Build button is unchanged, and with the switch off the application behaves as today.

### PDF pages follow the theme

9. **Dark pages in the dark theme.** In a dark theme the page background and the text take the theme's colours. A control in the PDF's head shows the document's own colours; the choice is the person's (`appearance.pdfPages`: `theme` or `original`, default `theme`) and applies to every PDF.
10. **Figures are never recoloured.** An image keeps every pixel. A figure included from a file (the common case of a plot in a manuscript) keeps its colours, on a white card of its own size. What follows the text is what belongs to it: rules of tables, underlines, the lines of an equation.
11. **What cannot be told apart is left as it is.** (The measurement of 2026-12-10 found that a drawing made inside the page keeps its hues with the chosen technique; this decision stays for what it does not cover.) A drawing made of lines inside the page, with no boundary that says it is a figure, may be indistinguishable from rules. For those the application prefers a figure that stays light on a dark page to a figure with wrong colours. Colours carry meaning in a plot; a wrong colour is a wrong reading.
12. **Display only.** The file is not changed. Export, print and "open outside" give the document's own colours. Anchors, quotes and the text layer do not depend on colour.
13. **Highlights stay readable.** The annotation colours of ADR-0056 are checked for contrast on a dark page; a colour that fails gets a dark variant, kept as the same named colour in the note.
14. **One component.** The manuscript's pane and the library's reader draw pages with the same component, so both get this, and the high-contrast scheme of ADR-0065 uses the same path with its own colours.

## How it is to be built

- Mockup first: drafts for the switch and its states (waiting, saving, building, built, failed with the older PDF, off) and for the control and a dark page, then the maintainer's review.
- Auto-build: one small state machine in the manuscript viewer (changed, quiet, saving, building, pending), tested with a fake clock; the server's `manuscript.build` is not changed.
- Dark pages: measured on 2026-12-10 (Chromium, pdf.js 6.4.299, fixtures made with pdflatex). The first text of this record said that pdf.js `pageColors` leaves images untouched. That was wrong: it runs one luminance filter over the finished page, and a photograph and an included plot both came out grey (0% of their pixels the same); nothing can be excluded from it. What is to be built is the second candidate: the colours that the page sets outside an included figure are mapped to the theme one drawing operation at a time, with no patch of pdf.js. Measured: a photograph and an included plot keep 100% of their pixels; a drawing made inside the page (TikZ) keeps its hues, which is better than decision 11 expected; black text is at about 10.5:1 on the dark page; the cost is about 2 to 3.5 ms a page. An included plot is drawn on a white card of its own size, because a plot with a transparent background would otherwise lose its black axes on the dark page.
- Not measured, to do before it is called done: real papers (the repository tracks one PDF of three pages; a generated document of 24 pages stood in), the maintainer's manuscript, scans, CMYK and ICC colours, PDFs made by Word or Beamer, a screen of double density, the annotation colours of decision 13. Coloured text keeps its hue and may fall under the contrast the theme promises (pure blue 2.7:1, violet 3.7:1): the colour map for text is still to be tuned. The technique depends on how pdf.js asks for its canvas; the measurement is run again on every upgrade of pdf.js.

## Acceptance

- A test with a fake clock: typing does not build; the quiet time saves and builds once; an edit during a build gives exactly one more build; a conflict gives no build; a failure gives no loop.
- A PDF fixture with text, a table rule, a photograph and an included vector plot: in dark pages the photograph's and the plot's pixels are the same as in the original colours, and the text meets the contrast the theme promises.
- Side-by-side screenshots of app and mockup, in both themes, looked at.

## Options considered

- **Build the unsaved text in a copy.** The file would stay unsaved. Rejected: the preprocessor and `\input` read the project, a second tree must be kept in step with it, and the PDF would show text that is nowhere on disk.
- **Build on save only** (the default of LaTeX Workshop, the maintainer's reference). Rejected as the default: it is not what was asked, since the person must still press a key; it is what the switch gives when off and the person saves and builds by hand.
- **Invert the whole page** with a filter, then invert images back. Rejected: it inverts every figure drawn with lines, and hue rotation does not give the colours back exactly.
- **Recolour the PDF with a LaTeX package** in the build. Rejected: it changes the file, works only for the manuscript and not for the library's PDFs, and the PDF a person sends would be dark.

## Consequences

Positive: the page beside the text is current without an act; the dark theme is dark in the place a person looks at most; figures can be trusted in both modes.

Negative: with the switch on, files are saved without Ctrl+S, which is a change of habit for someone who uses "unsaved" as a draft state; a long build runs often on a large manuscript (the quiet time and the switch are the remedies); some line drawings stay light on a dark page; one more setting in two places.

## Open, for the maintainer

- The quiet time's default (3 s) and its range.
- Whether dark pages are also wanted in the light theme's opposite case (a dark document on a light theme): not planned.
