# CSV as a mini-Excel without a calculation engine (owner, 2026-11-25)

Product rule: a CSV/TSV in Files is a small spreadsheet for data tables in general: edit, filter, sort, insert and delete rows and columns, and so on, **with no formulas and no calculation core** (computing belongs to the notebooks). It builds on U3 (`viewers/csv/`, `@kinquiria/formats` csv-document: cell edits touch only the edited bytes). Editable up to the 2 MB limit; larger stays read-only but can still be filtered and sorted as a view.

## T2. Spreadsheet behaviour for the table viewer (mockup first: `docs/design/mockups/files-csv-sheet.html`, from files-csv-edit.html; states `#select`, `#filter`, `#find`, `#columns`)
- **Selection and keys:** cell, range, row, column and whole-table selection (click, Shift+click, drag, Ctrl+A, header clicks); arrows, Tab/Shift+Tab, Enter/Shift+Enter, Home/End, PageUp/PageDown, F2 or typing to edit, Esc to cancel; copy, cut, paste of ranges as TSV (also from and to Excel/LibreOffice); delete clears; fill down/right (Ctrl+D/Ctrl+R); undo/redo (Ctrl+Z/Y) across edits, row and column operations.
- **Rows and columns:** insert above/below, delete, duplicate, move, multi-select delete; rename a column by editing its header (closes U3-1), insert/delete/move/duplicate/hide/show columns, resize width, freeze the header row and first columns, "remove duplicate rows", "trim whitespace", "change delimiter" (comma, tab, semicolon).
- **Filter and sort (a view, never rewrites the file):** per-column filter menu (text contains/equals, number ranges, empty/not empty, value list with counts), multi-column sort, a clear "filters on" indicator with a way to clear them; row numbers keep the file's row number; edits and deletes inside a filtered view act on the filtered rows; "Save as filtered copy" is out of scope.
- **Find and replace** in the table (Ctrl+F / Ctrl+H) with match count, case, whole cell, regex.
- **Large tables:** virtual scrolling for rows and columns (50 000 rows must stay smooth), no layout jump.
- **Types as hints, not formats:** the column type shown comes from the content (text, number, date, empty); no cell is ever re-formatted on save (a "007" stays "007", a quoted cell stays quoted unless edited).
- **Not in scope:** formulas, cell styles, merged cells, charts (that is U4), multiple sheets.
- **Accessibility:** ARIA grid pattern (role=grid, aria-rowindex/colindex, aria-selected), all of the above by keyboard, contrast and sizes follow Appearance.

Evidence: unit tests for every file-changing operation (bytes before/after, quoting preserved), e2e journeys (select/copy/paste, filter then edit then save, undo), parity pairs + allowlist with ADR-0060 section, screenshots light and dark, remaining differences listed. Do not commit.

## Owner decision 2026-11-25 (later): Jspreadsheet CE is the table editor
The grid is Jspreadsheet CE (MIT) in React; its look may differ from files.html (owner: "no importa si no se ve como la maqueta"), recorded in ADR-0060 by the worker. Our csv-document stays the model; its events also feed charts later (U4, ECharts).

## T3 (backlog, owner asked to add it): XLSX and ODS in Files
Open `.xlsx`, `.xls`, `.ods` (and `.xlsm` read-only) as a table: SheetJS Community Edition (Apache-2.0; its npm package is not published to the registry, it ships from cdn.sheetjs.com tarballs, so vendor or pin the tarball and record it in the lockfile). Read-only first sheet with a sheet switcher, then "Save as CSV" per sheet into the project. Never write back to xlsx. New format ids `xlsx`/`ods` in `@kinquiria/formats`, a viewer over the same grid, mockup first.
