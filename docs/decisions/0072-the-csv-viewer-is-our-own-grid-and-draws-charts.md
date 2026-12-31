# ADR-0072 — The CSV viewer is our own grid, and it draws a chart from columns chosen in the side panel

**Date:** 2026-12-10
**Status:** Accepted (intent; the maintainer's decisions of 2026-12-10: our own grid, and charts with a type and columns for X, Y, Z, colour and size chosen in the side panel; built on 2026-12-23; the rest was filled in afterwards and is the proposal the maintainer reviews)
**Implementation:** built (`packages/workbench-app/src/renderer/viewers/csv/`), except decision 14: the chart is drawn as SVG by the application, as `files-table.js` draws it, and ECharts is not installed (see the amendment). Jspreadsheet CE and jSuites are removed.
**Supersedes:** the grid decision of 2026-11-25 in [ADR-0060](0060-project-files-open-in-one-viewer-per-type-and-are-editable.md) ("the maintainer accepted that its grid does not look exactly like the mockup"), and unit U4 of that record as far as the CSV chart goes
**Related:** [ADR-0013](0013-desktop-workbench.md) decision 15 (ECharts) and decision 9 (caption and *n*); [ADR-0069](0069-licences-of-shipped-dependencies.md)

## Context

The maintainer, 2026-12-10: the context menu of the CSV viewer does not follow the light or dark theme; the viewer as a whole does not convince and should be reviewed and possibly redesigned; and plotting, asked for several times, is still missing. Then: *"quiero en el panel lateral unas herramientas de gráficos simple, que permitan seleccionar eje X, Y, Z de las columnas del csv, y seleccionar el tipo de gráfico, nada más simple que eso"*, and *"rejilla propia, pero no lo hagas ahora, solo haz la propuesta, así lo implementamos todo junto de una vez, la rejilla con los gráficos"*.

A read-only audit of the same day found:

- **The menu is the library's.** jSuites draws it with fixed colours (`#fff`, `#555`). The application's overrides in `styles/files.css` have the same weight and are loaded earlier, so the library wins. The editor of a cell, the scrollbars, frozen cells, the selection, the filter dialog and the floating panels take library colours too. (Read from the style rules; not observed in a browser.)
- **The application already does the work.** Every edit is a text operation on the file (`viewers/csv/edit.ts`); sorting, find and replace, undo, the view's state, saving and conflicts are the application's own. The library is used to draw rows, select cells, edit a cell and show its filter dialog.
- **The library is worked against.** Its filter row is switched on and hidden with a style, though the maintainer removed it on 2026-12-09; its inline handlers needed a patch to pass the content security policy; more than forty parity entries exist because the table's body is the library's markup; ten of its packages publish no licence (ADR-0069).
- **The chart was asked for on 2026-11-03** and stayed as unit U4, waiting for a mockup. ADR-0013 chose ECharts; it was never installed, and Bibliometrics draws its charts by hand.
- **Defects of data.** Between 2 MB and 16 MB the table shows 500 rows and the foot counts them all; above 16 MB the pane appears to stay blank (read from the code, not run). The server still computes the column summary the maintainer removed.
- **Against the mockups** (`files-csv-sheet.html`, `files-csv-edit.html`): the edit bar, "Edit cell F2", the foot's "N of M rows hidden by filters", the `NA` chip, the sort arrow with `aria-sort` and the filter dialog with counts are missing; seven menu items exist that no mockup draws.

## Decision

### The grid

1. **Our own grid.** One component draws the table. Jspreadsheet CE, jSuites and the packages they bring are removed, and with them the content-security patch and the ADR-0069 entries for packages without a licence.
2. **The mockup's markup.** The table is built with the markup, classes and copy of `files-csv-sheet.html` and `files-csv-edit.html`, as a grid for assistive technology (`role="grid"`, row and column headers, `aria-sort`). The parity entries of the CSV screens are removed; none is expected to remain.
3. **Everything that floats is the application's.** The menu is `ui/ContextMenu`, the dialogs and inputs are the application's, and no colour comes from anything but the tokens. The theme therefore cannot be missed by a part of the table.
4. **The model does not change.** Edits stay text operations on the file; sorting stays a view; find and replace, undo, the view's state, saving and the conflict card stay as they are. The grid is only what the library was: rows, selection, keyboard, the cell editor, the clipboard and column widths.
5. **Rows are drawn on demand** by the grid itself, at a fixed row height, with no new dependency.
6. **Only the data** (maintainer, 2026-12-09). The filter row and the server's column summary are deleted, not hidden.
7. **The menus are the mockup's.** Items, order and copy follow `files-csv-sheet.html` and `context-menus.html`; "Edit cell F2" is added; "Unfreeze header row" and "Clear filters and sorts" take the mockup's form. The seven items no mockup draws (Redo, Remove from sort, Move row up and down, Fill down and right, the comma delimiter) leave the menus unless the maintainer adds them to the mockup; their keys, where they have one, stay.
8. **What the mockups draw and is missing is built:** the edit bar, the foot's lines, the `NA` chip, the sort arrow, the rows drawn while loading, and the filter dialog with its values and counts.
9. **The size is said, and every row can be reached.** There is one way to read a table. A file too large to edit opens for reading and says so; the server gives rows by range, so the table shows all of them and the foot counts what is there. No table shows a part and counts the whole, and no file opens to a blank pane.
10. **Keyboard of a grid:** arrows, Home and End, Ctrl with arrows, Shift for ranges, Tab, F2 and Enter to edit, Esc to cancel, and the keys the mockups list. Each has a test.

### The chart

11. **A third mode.** The switch is Table, Text, Chart. The chart takes the place of the table.
12. **A few selectors in the side panel, and no more.** The type of chart is chosen first, and the panel then shows only the selectors that type takes: a column for X, a column for Y, a column for Z, a column for colour, a column for size. A table has more than three columns, so each selector names one role and takes any column that can fill it (maintainer, 2026-12-10: *"Z puede referirse solamente al eje 3D, mientras que podemos tener otros selectores para color, tamaño, etc."*).
13. **What each type takes.** Z is only the third axis, and choosing it makes the chart three-dimensional.

    | Type | X | Y | Z (third axis) | Colour | Size |
    | --- | --- | --- | --- | --- | --- |
    | Line | needed | needed | no | optional: one line per value | no |
    | Points | needed | needed | optional | optional | optional |
    | Bars | needed | needed | no | optional: one group per value | no |
    | Surface | needed | needed | needed | no | no |
    | Histogram | needed (numbers) | no: it is the count | no | optional: one histogram per value | no |
    | Heat map | needed | needed | no | needed (numbers): the value of each cell | no |

    A histogram chooses its bins by a stated rule and says their width; nothing is asked. A heat map takes the distinct values of X and of Y as its rows and columns, up to a stated number of each. Where several rows of the table fall in one cell, the cell shows their mean, and the chart says how many cells hold more than one row; an empty cell is drawn empty, never as zero.

    Colour takes a column of numbers (a scale, with its legend) or of text (one colour per value, up to a stated number of values; above it the panel says so and draws nothing by colour). Size takes a column of numbers only. A selector offers only the columns that can fill it, and an optional selector has "None". The list of types is short on purpose and is the maintainer's to change.
14. **ECharts**, as ADR-0013 decision 15 decided (ECharts-GL for a third axis), loaded only when the Chart mode is first opened. One chart component in `ui/`, coloured from the tokens in both themes, so that Bibliometrics can use it later; moving Bibliometrics is not part of this record.
15. **The chart draws what the table shows.** The view's filters and order apply. A row with a cell that is missing, or is not a number where one is needed, in any chosen column is left out and counted: the chart says in words how many rows are drawn and how many are not, and why. Nothing is filled in or guessed. The caption carries *n* (ADR-0013 decision 9).
16. **Many points are said.** Above a stated number of points the chart draws a sample and says so.
17. **The choice is remembered per file** with the view's state, never written into the CSV.
18. **Not in this record:** saving a chart as a file, exporting an image, several series, fitted lines, titles and styles. Each needs the maintainer's word and a mockup.

## How it is to be built

One delivery, in this order:

1. Mockup: the maintainer's pages already draw the table and its states. A draft `files-csv-chart.html` is made for the Chart mode and the side panel's selectors (states: nothing chosen, each of the six types with its selectors, points with colour and size, points with Z, a surface, a histogram, a heat map with cells of several rows, rows left out, sample, too many values for colour), for the maintainer's review.
2. The grid, behind the same viewer and the same specs (`tests/ui/src/files-csv.spec.ts`, 11 tests), which must keep passing; then the keyboard tests and the parity gate with no CSV entry.
3. The server: rows by range for a file too large to edit; the summary removed.
4. The chart component and the Chart mode.
5. The library and its styles removed; ADR-0069 corrected.

## Acceptance

- The parity gate passes for every CSV screen with no entry in the allow-list, and the menu is the application's in both themes (side-by-side screenshots, looked at).
- No package of Jspreadsheet, jSuites or LemonadeJS in any `package.json` or in the built application.
- A table of 100,000 rows scrolls without a pause a person notices, and its last row can be reached; a file above the editing limit opens for reading and says so.
- A chart of two columns with missing and non-numeric cells says how many rows it left out; the number is checked by a test against the file.
- Every existing CSV spec passes, and each key of decision 10 has a test.

## Options considered

- **Keep the library and strengthen the overrides,** replacing its menu with the application's. Cheap and without new risk. Rejected by the maintainer: each part of the library that appears later is light again, the markup and the licences stay as they are, and a full spreadsheet is more than a viewer that shows only data needs.
- **A headless table library** with our markup. It would bring new dependencies for the part the application already has (sorting, state), and windowing at a fixed row height is small.
- **A chart drawn by hand in SVG,** as Bibliometrics does. Rejected: three dimensions and large tables are the cases asked for, and ADR-0013 already chose the library.

## Consequences

Positive: one look and one menu in both themes; the mockup is met without exceptions; the licence risk and the security patch go; the chart asked for since November exists; a large table is read honestly.

Negative: the grid is ours to maintain (selection by ranges, the clipboard, keyboard, widths); while it is rewritten, editing can regress, and the existing specs are the guard; ECharts and ECharts-GL are large, which is why they load only on demand; menu items people may have used leave the menus.

## Open, for the maintainer

- What each chart type takes (decision 13); the histogram and the heat map were added by the maintainer on 2026-12-10. For the heat map: whether the mean is the right value for a cell with several rows.
- The seven menu items of decision 7: add to the mockup, or let them go.

## Amendment 2026-12-23: the simplified page

`files.html` now draws the table, its text and its chart on one page, and replaces `files-csv-sheet.html` and `files-csv-edit.html` as the drawing of decisions 7 and 8. The four actions of the edit bar are in the right-click menus of the row, the column and the cell, with their keys; the bar is gone. The rest of decision 8 stands. Agent's choice under ADR-0075, reversible.

What was built on that page, and the numbers the decisions left to state:

- **The chart is our own SVG, not ECharts** (decision 14), because the page draws it so and no dependency was to be added without asking. It lives with the viewer (`viewers/csv/chart.ts`, `chartDrawing.tsx`). It does not turn in three dimensions. Going to ECharts is still open to the maintainer.
- **Stated numbers:** a sample above 5,000 points; 8 values by colour; 24 values on an axis of bars or of a heat map, and the caption says how many have no place; a histogram has ⌈log₂ n⌉ + 1 groups.
- **A column fills a role of numbers when more than half of its values are numbers.** The rows where it holds something else are left out and counted apart from the ones with no value.
- **The first chart** takes the first columns that vary and fit, so the mode never opens on an empty page when the table can be drawn. They are taken in their order, the first across, as spreadsheets do (ADR-0109), and an axis is called what was said of its column when that is short (ADR-0097) (2026-12-30).

## Amendment 2026-12-25: the columns of the chart are in the dock

The maintainer: *"las opciones de graficar en el csv deberia tener un panel en el panel derecho y no ocupar espacio bajo el arbol de archivos"*. The selectors of decision 12 are no longer in the side panel, under the tree. While the chart is shown, the dock has a tab **Chart** between Agent and Details, which opens with the chart and goes away with it. What each type takes (decision 13) does not change.

## The chart is our own (2026-12-30)

Decision 14 named ECharts. The Chart mode is drawn by a component of the application, in SVG, with the tokens of the design: it does what the mode asks, it is exported as it is seen, and it adds no library. ECharts comes back only with a kind of chart that this one cannot draw.
