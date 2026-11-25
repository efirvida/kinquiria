# U7 Notebook in Files: a read-only view, never the JSON (ADR-0060, owner 2026-11-25)

Owner: opening a `.ipynb` in Files must not show its JSON. Today the `ipynb` format is opened by the text viewer (`viewers/index.ts`, formats `text, markdown, latex, ipynb, canvas`).

## T1. Notebook viewer in Files
- Mockup first: `docs/design/mockups/files-notebook.html` (+ css), from `files-text.html` and `notebook.html`: cells (code with source and kept outputs, Markdown rendered, raw), read-only, "Open in Notebooks" button in the viewer head, a mode "JSON" (Open as text) for the person who wants it.
- Viewer `viewers/notebook/` registered for `ipynb` with priority above `text`; reuses the notebook view's own cell and output components (after the Monaco change of notebook-monaco.md has merged, so cells look the same). `ipynb` leaves the text viewer's default but stays openable there (`candidates`, project.yaml `viewers`).
- *Open in Notebooks* goes through the one entry point (ADR-0060 §4, `openInWorkspace`); if A3 (file action registry) is not built, draw the action unavailable with its reason, per CLAUDE.md.
- Same for `canvas` (mind maps) is U10, not this task.
- Parity pair + allowlist + screenshots light/dark per CLAUDE.md.

Sequence: after notebook-monaco T1 is merged.
