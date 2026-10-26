# @gentle-science/workbench-app

The desktop workbench (ADR-0013): an Electron shell and a React 19 renderer built with Vite. The server it talks to is [`@gentle-science/workbench-server`](../workbench-server/README.md), which runs in a utility process.

The app is unpackaged. It has no installer and has not been run against a live model, a network or a TeX toolchain.

## Install

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --filter @gentle-science/workbench-app setup:electron
```

Electron 45 has no install script, so the second command fetches its binary once. It needs network. Node 22.19 or newer is required.

## Build

```sh
pnpm --filter @gentle-science/workbench-app build
```

This runs `tsc --build` (which also builds the server) and `vite build`. The output is in `dist/`: `main/`, `preload/` and `renderer/`.

## Start

The short way, from the repository root:

```sh
pnpm ui                   # build, then open a demo project in ~/gs-demo (created from the test fixture if missing)
pnpm ui --agent           # the same, replaying the recorded demo agent (no model is called)
pnpm ui /path/to/project  # build and open your own project
pnpm ui --no-build        # open what is already built
pnpm ui --help            # every option
```

The script also fetches the Electron binary once if it is missing. It never deletes a folder.

The long way:

Build first: `electron .` loads `dist/`.

```sh
WORKBENCH_PROJECT=/path/to/project pnpm --filter @gentle-science/workbench-app start
```

| Variable | Meaning |
| --- | --- |
| `WORKBENCH_PROJECT` | The project folder. Also `--project <dir>`. Default: the current directory. |
| `WORKBENCH_REGISTRY` | The libraries file. Default: `libraries.json` in Electron's user data folder. |
| `WORKBENCH_AGENT_SCRIPT` | A recorded agent script to replay. Without it the agent is unavailable. |
| `WORKBENCH_TEST` | `1` keeps the window hidden. Used by the tests. |

For a demo agent, point `WORKBENCH_AGENT_SCRIPT` at `packages/workbench-server/src/fixtures/agent-demo.json`. The script is replayed, not a model.

Without a display, add `--ozone-platform=headless` on Linux.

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

## Security model

- **Renderer.** `contextIsolation` and `sandbox` are on, `nodeIntegration` is off. `require`, `process` and `module` are undefined in the page. Every permission request is denied, new windows are refused, and navigation away from the app's own page is cancelled.
- **Preload.** A sandboxed CommonJS file that requires only `electron`. `window.workbench` has exactly two functions, `request` and `subscribe`. The two native dialogs (`dialog.chooseFolder`, `dialog.chooseFile`) are requests that the preload sends to main, and main answers only its own window. A server refusal is rejected as a plain object, because Electron's context bridge strips `code` and `data` from an `Error`. The renderer turns it back into a typed error.
- **Server.** It runs in a utility process, joined to the window by a `MessagePort`. No TCP port is opened.
- **CSP.** `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'`. Because `style-src` forbids injected `<style>` elements, CodeMirror mounts in a shadow root, where it adopts a constructable stylesheet. xyflow's stylesheet ships as a file and is loaded as its own chunk.

## Tests

```sh
pnpm --filter @gentle-science/workbench-app test   # node tests: transport, preload, canvas mapping
pnpm test:ui                                       # Playwright, from the repository root
```

The Playwright specs are in `tests/ui` and are described in [`tests/ui/README.md`](../../tests/ui/README.md). A global setup builds this package first. The app specs run the built renderer in headless Chromium against the server's loopback HTTP+SSE transport, in the light and dark themes. They check aria snapshots, axe (no serious or critical violation), the colour and token rules, the keyboard, and that no internal agent name is shown. Every request outside the loopback origin is aborted. A `*.contract.spec.ts` per view validates the server's responses and events. `electron.spec.ts` launches the real app in the light theme only.

`mockups.spec.ts` also runs under `pnpm test:ui`. Its 22 failures at the Map view commit are axe and CSS findings in the old mockup HTML, not in the app. To run only the app's specs, name them: `pnpm --filter @gentle-science/ui-tests exec playwright test src/app.spec.ts src/library.spec.ts`.

## Product name

The name shown in the window comes from one constant, `src/renderer/product.ts`, because it is undecided.
