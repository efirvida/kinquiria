# New file and New folder in the Files tree (owner 2026-11-25: "falta un botón para crear archivos y carpetas")

## T1. The side panel's New file and New folder buttons work
State: both buttons are drawn but `unavailable` in `views/files/FilesShell.tsx`; the server already has `files.create` (also `files.rename`, `files.delete`, `files.read2`), see `workbench-server/src/methods.ts`.

- Mockup first (none draws the flow): `docs/design/mockups/files-new.html` (+ css) from `files.html`: an inline name row in the tree (input with the file/folder icon) under the selected folder (or the root), Enter creates, Esc cancels, an error under the input (exists, invalid name, outside the project) in words; states `#file`, `#folder`, `#error`. The context menu of `context-menus.html` already lists "New file…" / "New folder…": wire those too if its tree menu exists in the app; if it does not, leave it and say so.
- Build it: no dialog, inline as the mockup; after creating, the tree reloads, the new file opens in its viewer (text for an unknown extension), a new folder is expanded and selected. A folder name may contain `/` only to nest; refuse `..`, absolute paths, `.git` (the server refuses too: show its reason, never echo content).
- Tests: unit for the name checks, e2e journey in tests/ui (create file, create folder, create existing → error), parity pair + allowlist + screenshots light/dark per CLAUDE.md.
Do not commit; return files changed, results, screenshot paths, remaining differences.
