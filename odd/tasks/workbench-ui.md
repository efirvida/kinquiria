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

- **T1** | done (2026-10-25) | `79a9134`, `9958b07`. Server: 19 `node:test` tests. App: 7 Playwright passed, 1 skipped (Electron in dark, by design). Headless Electron works with `--ozone-platform=headless`. Gaps: Linux only, unpackaged, IBM Plex not bundled, no pi-driver session.
- **T2** | done (2026-10-25) | `d06e478`, `1c5fc38`, `28f090a`; settings-models and connect-a-provider mockups for decision 21 (`5485f9d`, `9322b95`). The library manager and folder import pages pass axe, links, tokens and console checks in both themes; the models and providers pages pass 6 of 6, also re-run without `--update-snapshots`. Gaps: layout was read in CSS for the first two pages, not seen; their aria snapshots were not written at that point.
- **T3** | done (2026-10-25) | `f61b728`, `ad97869`, `7558113`. Server 42 tests, library package 476, all passing. Offline: no HTTP client is created, and `lookupOnline` is refused. Gaps: cancel only between files, `library.sources` not cached, `library.path.save` emits no event, no offline fixture for `identified`.
- **T4** | done (2026-10-25) | `7030093`, `5595842`, `07a8167`, `f6b682d`, `2acb71f`, `b0f2089`. 46 passed, 2 skipped, 0 failed (app, library, contract, Electron); axe clean on four screens; a flake found with `--repeat-each=8` and fixed (20 of 20). Gaps: ambiguous-file choice, copy between libraries, drag reorder; a task has no file name; only four of six import outcomes seen in a browser.
- **T5** | done (2026-10-26) | `7726f5b`, `f0f2b21`, `20a9769`, `0d67210`, `7c430ce`, `a4dea9b`. Server 74 tests (+32). View 78 passed, 2 skipped; files specs 160 passed at `--repeat-each=5`. Gaps: no PDF viewer, watcher run on Linux only, no screenshot looked at, Electron did not launch the Files view.
- **T6** | done (2026-10-26) | `68dd96f`, `2f9a475`, `b509045`, `2a878d4`. Server 83 tests (+9). View 109 passed, 3 skipped; agent specs 120 passed at `--repeat-each=4`. A mutation that leaks the internal name fails the naming scan. Gaps: only the scripted driver; no model selector, attach, proposal cards or rename; streaming in place only checked by item ids.
- **T7** | done (2026-10-26) | `3425464`, `8c58953`, `caf3aba`, `9c0c55e`. Server 96 tests (+13). View: 149 passed, 3 skipped; Discover alone 40 runs. Search offline sends nothing (`sent === 0`, `refused === 5`). Gaps: no per-row import of results, no saved searches, the native file dialog was not driven, `importRun` could not be reused so `library.importFile` calls the same library path.
- **T8** | done (2026-10-26) | `5e193c5`, `c336f5d`, `d3f39c5`, `bcf1f3b`, `30f5986`, `6e02ac1`. Server 121 tests (+25). View 180 passed, 4 skipped; full run 222 passed, 4 skipped, 22 failed, all 22 in old mockup specs. App node tests 8. Five mutations each caught by one named test. Findings: the strict CSP needed a shadow-root editor; the context bridge drops `code` and `data` from an Error. Gaps: no comments, tracked changes, ghost widgets, context menu, SyncTeX or real PDF; the view was written before its specs, so RED is by mutation.
- **T9** | done (2026-10-26) | `7c5194c`, `0f35b40`, `f66ad1b`, `c923d0a`, `68c7457`, `1c0d204`. Server 169 tests (+48). View: 219 passed, 5 skipped, 0 failed; full run 261 passed, 5 skipped, 22 failed (old mockups). App node tests 20. xyflow 12.12.0 with its stylesheet unchanged, as a lazy chunk. Gaps: JSON Canvas validator written from memory (check against jsoncanvas.org), no agent proposals, claim wikilinks unchecked, the image embed path never ran, no mutation checks, xyflow attribution hidden (owner to confirm).
- **T10** | in progress | Server done (2026-10-26): `ad3882d`, `695078f`; 199 tests, 0 failed; no kernel by default and zero spawns asserted. The view is being built by another worker and has no evidence yet (spec: [`workbench-notebook-view.md`](workbench-notebook-view.md)). Gaps: keep output as an Artifact, a real kernel and managed environment.
