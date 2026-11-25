# U3 CSV editing in Files (ADR-0060 §5, §11)

## T1. Mockup, then the CSV viewer edits cells, with Table and Text modes

Goal: a CSV/TSV opens in Files as an editable table (edit a cell, add/delete a row, add/delete a column) and a Text mode (Monaco, the shared buffer), saved through the host's single Save. Writes change only the edited cells' bytes and re-quote only those cells (`applyCellEdits` / `serializeCsvDocument` in `@kinquiria/formats`).

Steps, in order:
1. Draw `docs/design/mockups/files-csv-edit.html` (+ css) from `files.html` / `files-text.html` (read them and their css): Table/Text mode switch, editing a cell, row/column actions, dirty tab, conflict. Keep tokens only.
2. Build it in `packages/workbench-app/src/renderer/viewers/csv/` following the viewer registry (`viewers/index.ts`, `viewers/types.ts`): modes Table and Text, `contributions.save`, the DocumentHandle's `setText`.
3. Tests: unit tests for the edit path; add a parity pair in `tests/ui/src/parity.spec.ts` with seeds in `files-parity.ts`; list every remaining difference in `tests/ui/parity-allowlist.json` with an ADR section in ADR-0060.

Rules (CLAUDE.md): the mockup is the spec, nothing omitted or invented, no deliberate differences without an ADR; take side-by-side screenshots (light and dark) into `.playwright-mcp/` and list remaining differences in the report. Do not edit existing mockups. Do not commit; return the diff summary and evidence.
