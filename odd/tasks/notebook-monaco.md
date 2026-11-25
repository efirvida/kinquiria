# Notebook cells in Monaco (ADR-0060, "Q1 decided")

## T1. Replace the CodeMirror cell editor with the shared Monaco TextEditor

Read first: CLAUDE.md, ADR-0060 section "Q1 decided", `renderer/ui/TextEditor.tsx`, `views/notebook/CodeEditor.tsx`, `views/notebook/python.ts`, `views/notebook/CellView.tsx`, ADR-0064 (keys) and ADR-0062.

Goal: `CodeEditor` keeps its props and `FocusHandle` (so CellView changes little) but is Monaco underneath, through `ui/TextEditor.tsx` (extend that wrapper with what a cell needs; the text viewer and manuscript must keep working). Keep: run keys, split at cursor, kernel completions (Monaco completion provider over `complete`), cell label (aria-label), numbers on/off, goTo(line), focus, Python highlighting, the colour scheme and font size of Appearance. Many editors per notebook: mount Monaco only for the focused or visible cell, others show their source as static highlighted text with the same metrics; no jump in layout when it mounts. Auto-height per cell as today. Remove the CodeMirror dependencies and the shadow-root code if nothing else uses them. Notebook keys test and e2e journeys must stay green.

Evidence: unit/e2e tests that exist for the notebook pass; parity pairs for notebook screens: list any new difference in `tests/ui/parity-allowlist.json` citing the ADR section; side-by-side screenshots light and dark in `.playwright-mcp/`; list remaining visible differences. Do not edit existing mockups. Do not commit.
