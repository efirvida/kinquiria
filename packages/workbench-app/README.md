# @kinquiria/workbench-app

The desktop workbench (ADR-0013): an Electron shell and a React 19 renderer built with Vite. The server it talks to is [`@kinquiria/workbench-server`](../workbench-server/README.md), which runs in a utility process.

The app is unpackaged. It has no installer and has not been run against a live model, a network or a TeX toolchain.

## Install

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --filter @kinquiria/workbench-app setup:electron
```

Electron 45 has no install script, so the second command fetches its binary once. It needs network. Node 22.19 or newer is required.

## Build

```sh
pnpm --filter @kinquiria/workbench-app build
```

This runs `tsc --build` (which also builds the server) and `vite build`. The output is in `dist/`: `main/`, `preload/` and `renderer/`.

## Start

The short way, from the repository root:

```sh
pnpm ui                   # build, then open the app on its Welcome screen (no project is loaded)
pnpm ui <path/to/project.yaml>   # build, then open that project
pnpm ui --agent           # the same, replaying the recorded demo agent (no model is called)
pnpm ui --no-build        # open what is already built
pnpm ui --help            # every option
```

The script also fetches the Electron binary once if it is missing. It never deletes a folder.

The long way:

Build first: `electron .` loads `dist/`.

```sh
WORKBENCH_PROJECT=/path/to/project pnpm --filter @kinquiria/workbench-app start
```

| Variable | Meaning |
| --- | --- |
| `WORKBENCH_PROJECT` | Explicit startup project. `--project <dir>` takes precedence. Without either, the app opens on the Welcome screen with the recent projects (last used first) and loads nothing by itself; never uses cwd implicitly. `pnpm ui` follows the same rule: `pnpm ui <dir>` opens that folder,  |
| `WORKBENCH_REGISTRY` | The libraries file. Default: `libraries.json` in the data folder (`~/.kinquiria`), or `libraries.json` under `KINQUIRIA_HOME`. Its parent directory also isolates project history when explicitly supplied. |
| `KINQUIRIA_HOME`, `KINQUIRIA_CONFIG_HOME`, `KINQUIRIA_DATA_HOME` | The app keeps configuration (settings, keys, providers, its Pi, Electron's state) in the OS configuration folder (`~/.config/kinquiria` on Linux) and shared data (libraries, the embedding model, recent projects) in `~/.kinquiria`. `KINQUIRIA_HOME` puts both in one folder; the other two name each. |
| `WORKBENCH_AGENT_SCRIPT` | A recorded agent script to replay. Without it the agent is unavailable. |
| `WORKBENCH_TEST` | `1` keeps the window hidden. Used by the tests. |

For a demo agent, point `WORKBENCH_AGENT_SCRIPT` at `packages/workbench-server/src/fixtures/agent-demo.json`. The script is replayed, not a model.

Without a display, add `--ozone-platform=headless` on Linux.

## Desktop project lifecycle (host API)

This is the backend contract for the project selector; the selector UI is a separate work unit.
`window.workbench` still exposes **only `request` and `subscribe`**. Its existing MessagePort stays
connected to main, which validates host requests and relays workspace requests to the active utility
process. No TCP endpoint, Node access or additional preload capability is exposed.

The shared `Methods` types and runtime validators declare these desktop-only requests:

| Request | Params | Result/effect |
| --- | --- | --- |
| `project.session` | `{}` | Current project session, including restoration errors. |
| `project.open` | `{ path: string }` | Validate/open an existing directory and synchronize `project.yaml` through the harness helpers (ADR-0025). A folder without a descriptor receives one; an invalid/unsupported descriptor is never overwritten. |
| `project.create` | `{ parent: string, name: string }` | Exclusively create one child folder, then open it. Parent must exist. Name must be a single nonblank folder component, without surrounding whitespace, separators or control characters; `.` and `..` are rejected. An existing folder is never reused or overwritten. |
| `project.clearRecent` | `{}` | Clear the recent list, retaining last/active project for restoration. |
| `project.cancel` | `{}` | Cancel the pending open and all opens queued before this request; retain the old active workspace. |

All five return `{ active, recent, last, error, prepared? }`. `prepared`, when present, is the
validated `project.prepare` snapshot for the active workspace. Any project-data change event
invalidates it; it is never a promise that old data stays current. `active` and `last` are either `null` or
`{ path, name }`; `recent` is an ordered, canonical-path-deduplicated array of those entries;
`error` is `null` or a restoration/shutdown/history failure message. Successful changes also emit
`project.changed` with that same session object. Subscribe before requesting changes, and use
`project.session` to obtain the initial/restored state. The selector can remain visible with an
active restored project; there is no backend navigation or implicit selector dismissal.

History is user-global, **never in `project.yaml`**. `projects.json` lives beside an explicit
`WORKBENCH_REGISTRY`, otherwise under `KINQUIRIA_HOME`, otherwise Electron's `userData`.
It uses a validated version-1 JSON document and atomic file replacement. Invalid history is reported
and left untouched; no new project is opened until it is repaired externally. Missing last-project
folders report an error without falling back to cwd or discarding the recent list.

Opens are serialized. Main subscribes to the candidate's validated `project.preparing` events
before calling `project.prepare`; only matching candidate-path progress is forwarded before
activation. A validated preparation snapshot and `app.info` (for the project name) must both
succeed before last/recent is committed and the active backend changes. Candidate progress is
not activation: T3 should use `project.changed` or the successful open result to adopt a project.
Cancellation/failure stops candidate progress and snapshot adoption while retaining the old project.
Only `isHostProjectMethod`'s exact five names are main-owned; `project.prepare` remains server-owned.

`project.prepare({})` returns `{ projectPath, stages, records }`. Stages, in order, are `libraries`,
`saved-search-results`, `comments`, `keywords`; each is `{ stage, status, reason? }`. Supported
stages become `loaded` only after local public data reads finish. Comments is explicitly
`unavailable`, with reason `Comments and annotations have no server read API.`; manuscript
proposals are not misrepresented as comments. Progress event data is `{ projectPath, stage }`,
where `stage` has that same shape and status `loading`, `loaded`, or `unavailable`. A failed
prepare rejects; no complete snapshot is returned. All currently supported stages must finish.

Each snapshot record is `{ method, params, result }`, validated against that read RPC's schema.
The shared bridge cache used by `useRequest` adopts these actual public results, including
library pages/source details, persisted discovery runs/expansions, saved-search metadata,
concepts, project keywords and supported keyword recognition choices. PDFs, remote searches,
inference and kernels are never prefetched. Cache keys canonicalize method/params (including
sources' equivalent absent/zero offset). Revisits reuse results; `reload()` evicts the exact read.
Data-change and agent progress events invalidate preparation; `project.changed` clears the old
workspace before adopting its new snapshot. Late old replies reject with `project_changed` and
cannot fill the new cache. A/B/A never revives A's old snapshot. HTTP/browser mode prepares only
its fixed startup workspace and gains no arbitrary-folder project manager.

A failed/cancelled candidate leaves the previous server and committed history active. Preparing a
valid candidate can already create/synchronize its descriptor; cancellation/startup failure does not
delete the newly created project folder. After activation, main awaits the previous utility's
shutdown acknowledgement **after `server.close()` flushes existing project-local services**. A/B/A
switches therefore recover independent agent sessions from each project's `.workbench/sessions`;
production driver cwd and conversation context are also project-scoped. Shutdown has a 30-second
deadline. A negative acknowledgement, unexpected exit or timeout triggers forced cleanup and an
explicit warning that conversation flush is unconfirmed; a post-commit failure appears in session
`error`, not as a false rollback. App quit also awaits this handshake.

Host refusals retain their `code` and `message` through the existing preload error transport:
`invalid_params`, `invalid_project`, `project_exists`, `invalid_history`, `cancelled`,
`no_project`, `project_changed`, or a startup/backend failure (`project_failed`, `server_closed`,
`server_timeout`). Malformed request envelopes return `invalid_request`. Workspace methods remain
unavailable with `no_project` until a project is active. The standalone browser/HTTP server remains
bound to its explicit startup project and does not implement a separate project manager.

## Building a view: the mockup is the specification

Every new view, and every new feature in a view, is built from its mockup in `docs/design/mockups/`. It must match the mockup in function and in look.

- **Function:** the same regions, side-panel sections and items, toolbars and actions, dock tabs, filters, menus and empty, loading and error states.
- **Look:** the same layout, components, copy and type.
- **Not yet backed by the server:** an element is still shown, in an honest *not yet available* state, never left out.
- **Different from the mockup:** a difference is allowed only when an ADR decision says so. A conflict between the mockup and an ADR is decided by the owner.
- **Done:** a view is done only after a side-by-side comparison with its mockup, in light and dark.

Some views built before this rule drifted from their mockups. They will be adjusted from the fidelity audit in `odd/tasks/workbench-fidelity.md`.

## Views

Each view works with no model and no network. The routes are hash routes (`#/library`, `#/files`, and so on).

| View | What it does | Known gaps |
| --- | --- | --- |
| Agent | Sessions, a conversation with a trace of tools and background work, dialog cards. Says why when the agent is unavailable. | Only a scripted agent is wired. No model or thinking selector, attach, proposal cards or session rename. |
| Library | Switcher, reference table, reference detail, library manager, editable resolution path, same-work view, folder import with progress, cancel, resume and per-file review. | No candidate choice for ambiguous files, no copy between libraries, no drag to reorder. A task shows `File n of N`, not a file name. |
| Discover | Ask, From sources and Build the query modes, live parse with the error position, offline search, file import of BibTeX, RIS and CSL-JSON. | Ask the agent only links to the Agent view. No per-row import of results, no saved searches. |
| Files | Lazy file tree with git markers, text, CSV (with column summaries) and image viewers, a folder menu. | No PDF viewer. No search in the table, no refresh button. Tabs reset when you leave the view. |
| Manuscripts | CodeMirror 6 LaTeX editor, outline, save with a conflict card, agent proposals decided only after a confirmation, a build pane. | No comments, tracked changes, ghost widgets or context menu. The build says no TeX toolchain is present. No way to create a `.tex` file. |
| Maps and notes | JSON Canvas editor on xyflow with text, file, link and group nodes, a nodes list, wikilinks, save with a conflict card. | No agent proposals. `[[C-004]]` links show as unchecked. No Notes list, node resizing, minimap or context menu. |

The Notebook view edits `.ipynb` cells and saves them with a conflict check. There is no kernel in this build, so *Run* says so; runs are tested with a fake kernel only.

### Reference document-type filter

The library tree's children use the same document kinds, labels and per-library counts as
Bibliometrics → Document types. Only kinds present in that library appear. Selecting a child
opens References for that library and kind; selecting a library parent or All libraries clears
the kind without clearing the reference search. Counts describe the whole library, independently
of search and pagination. Hosting containers such as journals and repositories do not split
journal articles into separate document kinds.

`library.sources` accepts optional `workKind` (a nonblank, case-sensitive string). It matches
the existing source work kind; `unknown` matches sources without one, just as Bibliometrics does.
Omitting it preserves the existing response and behavior. Counts come from the existing
`library.bibliometrics` query, not an additional classification API.

## Security model

- **Renderer.** `contextIsolation` and `sandbox` are on, `nodeIntegration` is off. `require`, `process` and `module` are undefined in the page. Every permission request is denied, new windows are refused, and navigation away from the app's own page is cancelled.
- **Preload.** A sandboxed CommonJS file that requires only `electron`. `window.workbench` has exactly two functions, `request` and `subscribe`. The two native dialogs (`dialog.chooseFolder`, `dialog.chooseFile`) are requests that the preload sends to main, and main answers only its own window. A server refusal is rejected as a plain object, because Electron's context bridge strips `code` and `data` from an `Error`. The renderer turns it back into a typed error.
- **Server.** It runs in a utility process, joined to the window by a `MessagePort`. No TCP port is opened.
- **CSP.** `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'`. Because `style-src` forbids injected `<style>` elements, CodeMirror mounts in a shadow root, where it adopts a constructable stylesheet. xyflow's stylesheet ships as a file and is loaded as its own chunk.

## Tests

```sh
pnpm --filter @kinquiria/workbench-app test   # node tests: transport, preload, canvas mapping
pnpm test:ui                                       # Playwright, from the repository root
```

The Playwright specs are in `tests/ui` and are described in [`tests/ui/README.md`](../../tests/ui/README.md). A global setup builds this package first. The app specs run the built renderer in headless Chromium against the server's loopback HTTP+SSE transport, in the light and dark themes. They check aria snapshots, axe (no serious or critical violation), the colour and token rules, the keyboard, and that no internal agent name is shown. Every request outside the loopback origin is aborted. A `*.contract.spec.ts` per view validates the server's responses and events. `electron.spec.ts` launches the real app in the light theme only.

`mockups.spec.ts` also runs under `pnpm test:ui`. Its 22 failures at the Map view commit are axe and CSS findings in the old mockup HTML, not in the app. To run only the app's specs, name them: `pnpm --filter @kinquiria/ui-tests exec playwright test src/app.spec.ts src/library.spec.ts`.

## Product name

The name shown in the window comes from one constant, `src/renderer/product.ts`, because it is undecided.
