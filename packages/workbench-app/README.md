# @kinquiria/workbench-app

The desktop application: an Electron shell around a React interface. The interface holds no data of its own;
everything comes from [`@kinquiria/workbench-server`](../workbench-server/README.md) through one bridge.

## Run

```sh
pnpm ui                    # from the repository root: build and start
pnpm ui path/to/project
```

## Layout

| Path | What it holds |
| --- | --- |
| `src/main/` | Electron's main process: the window, starting and stopping the server process of a project (`project-process.ts`, `project-lifecycle.ts`), native dialogs, the `kq-file:` scheme that streams project files. |
| `src/preload/preload.cts` | The only thing exposed to the page: `window.workbench` with `request` and `subscribe`. |
| `src/renderer/main.tsx`, `App.tsx`, `route.ts` | The start of the page, the frame, and the hash routes. |
| `src/renderer/bridge/` | `useRequest`, `useEvent`, `useBridge`: how a component calls the server and hears events. |
| `src/renderer/transport.ts` | The HTTP transport used in a browser. |
| `src/renderer/views/` | One folder per place: `library`, `reader`, `discover`, `systematic`, `notes`, `map`, `analysis`, `notebook`, `scripts`, `environments`, `ledger`, `files`, `agent`, `settings`, `setup`, `startup`. |
| `src/renderer/viewers/` | What opens a file inside Files, by format; registered in `viewers/index.ts`. |
| `src/renderer/ui/` | Shared components: `Icon`, `Modal`, `Menu`, `Tabs`, `Splitter`, `TextEditor` (Monaco), `Markdown`, `Diff`, `Unavailable`, ... One component per piece of UI. |
| `src/renderer/shell/` | The command palette, notices, the "For you" list. |
| `src/renderer/i18n/` | Lingui catalogs (`en`, `es`, `pseudo`) and the sentences of the server. |
| `src/renderer/languages/` | Monaco language definitions for LaTeX, BibTeX and JSON. |
| `src/renderer/appearance/`, `theme.ts`, `styles/`, `app.css` | Themes, editor colour schemes, zoom; the styles, which import the mockups' CSS. |
| `src/renderer/product.ts` | The product's name, in one place. |
| `test/` | Unit tests of pure logic (`node --test`, no browser). |
| `scripts/` | `run.mjs` (`pnpm ui`) and `i18n.mjs` (extract and check translations). |
| `electron-builder.yml`, `assets/` | Packaging. |

## Rules of the interface

- **The mockup is the specification.** A screen is built from its page in `docs/design/mockups/`, with the
  same structure, class names and copy. The parity gate compares them.
- **One way to the server.** Components use the bridge hooks. No `fetch`, no `ipcRenderer`, no Node API.
- **Every visible string is translatable** (`t`, `Trans`, `msg` of Lingui) and exists in English and
  Spanish.
- **Nothing dead on screen.** A control that cannot work now is drawn unavailable with the reason in words
  (`ui/Unavailable.tsx`); a function that is not built is not drawn.
- **The page is locked down.** Context isolation and the sandbox are on, Node integration is off, and the
  Content Security Policy in `src/renderer/index.html` allows only the application's own scripts.

## Commands

```sh
pnpm --filter @kinquiria/workbench-app build            # tsc, then the Vite bundle
pnpm --filter @kinquiria/workbench-app test             # unit tests in test/
pnpm --filter @kinquiria/workbench-app i18n:extract     # update the catalogs from the code
pnpm --filter @kinquiria/workbench-app i18n:check       # fail when a string has no translation
pnpm --filter @kinquiria/workbench-app package:linux    # build an AppImage into release/
```

The tests of the interface itself are in [`tests/ui`](../../tests/ui/README.md).

Only the Linux AppImage is meant for people. `package:windows` and `package:mac` make unsigned packages to try, each on its
own system (`.github/workflows/other-packages.yml` does it). No release has been published.

### Size and memory

Measured on 2026-12-26 on Fedora 44, x86-64:

| What | Figure |
| --- | --- |
| The AppImage | 196 MB |
| Memory at rest on *Welcome* | about 400 MB |
| Memory at rest with an empty project, also after visiting six of its places | about 390 MB |

The memory is the sum of what the application's seven processes hold (PSS), read when nothing had happened for twelve seconds. Measure it
again with `node scripts/idle-memory.mjs <pid of the application>`. A notebook's kernel, the grammar checker and the model of the search by
meaning are programs of their own, and take their memory only while they run.

## Read next

- [Adding a view or a viewer](../../docs/guides/adding-a-view-or-viewer.md)
- [Translations](../../docs/guides/translations.md)
- [Running and debugging](../../docs/guides/debugging.md)
- [ARCHITECTURE.md: the interface](../../ARCHITECTURE.md#the-interface)
