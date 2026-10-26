# Desktop workbench UI, built in vertical slices (ADR-0013, ADR-0015; #190, #191)

The goal is an app that starts, shows a real library's data and passes the UI tests. Each slice is tests plus one commit. The design comes before the code: the mockups in `docs/design/mockups/` are the visual source of truth.

## Constraints

- **Process model:** Electron is a thin shell. The `workbench-server` runs in a `utilityProcess`. The renderer runs with context isolation and the sandbox, and talks to the rest only through a typed preload.
- **Libraries and dependencies:**
  - React 19, CodeMirror 6, xyflow and ECharts, as ADR-0013 names them.
  - Vite is the renderer bundler, chosen by the owner on 2026-10-25.
  - Every dependency is pinned exactly, with its license verified in the registry.
- **What the UI shows:**
  - One agent. No internal agent, posture or gentle-pi name ever appears.
  - The product name comes from one swappable constant, never "gentle-science".
- **Records and models:**
  - Records are the only truth. Indexes are derived and can be thrown away.
  - A model's selection is a proposal, and only a person accepts it.
- **No live run of anything external:** no network, keys, live models, remote execution or model downloads.

## Tasks

- **T1** | spike | Shell. The spec is [`workbench-shell.md`](workbench-shell.md):
  - the `workbench-server` package: protocol, port and loopback HTTP transports, utility entry;
  - the `workbench-app` package: Electron main, preload and the React renderer, built with Vite;
  - Playwright headless integration and Electron launch tests.
- **T2** | design | Mockups and an ADR-0013 extension for:
  - the library manager and switcher, the editable resolution path, per-source library labels, cross-library actions and the conflict view (#191);
  - folder-of-PDFs import: progress with cancel and resume, and the per-file review (#190).

  The new mockups must pass axe, aria and the static checks.
- **T3** | server | Library methods over `packages/library` and `packages/harness`, with no duplicated logic:
  - catalogue and source detail;
  - libraries and the resolution path;
  - folder import with progress, cancel and resume;
  - retrieve with match any/all.
- **T4** | view | Library: table, detail, library manager and folder import. Playwright tests (aria, axe, links) plus a contract test.
- **T5** | view | Files, with tests.
- **T6** | view | Agent: a conversation over the ScriptedDriver, with the work trace. Tests.
- **T7** | view | Discover, with tests.
- **T8** | view | Manuscript (CodeMirror), with tests.
- **T9** | view | Map (xyflow), with tests.
- **T10** | view | Notebook, with tests.

## Log
