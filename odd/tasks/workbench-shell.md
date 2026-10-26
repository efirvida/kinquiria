# Workbench shell spike (ADR-0013 decisions 1–2, ADR-0015 decision 1)

Build the thinnest shell that proves the process architecture. **No view yet** beyond one status screen. Work in `/home/efirvida/Desktop/dev/gs-wt/workbench` (branch `feat/workbench-ui`).

## What to build

### 1. `packages/workbench-server` (`@gentle-science/workbench-server`, Node, tsc composite like `packages/driver`)
- `src/protocol.ts`: the message layer, version `1`.
  - `WorkbenchRequest = { id: string; method: M; params }`, `WorkbenchResponse = { id; ok: true; result } | { id; ok: false; error: { code: string; message: string } }`, `WorkbenchEvent = { event: string; data }`.
  - One typed method map (`Methods`: method name → `{ params; result }`). The renderer imports **types only** from here.
  - Hand-written runtime validators: `parseRequest(unknown)`, `isResponse`, `isEvent`. No schema library.
  - Spike methods: `app.info` → `{ protocol: 1; projectName: string; serverPid: number }` (projectName = basename of the project dir), and `app.ping` → `{ pong: true }`.
- `src/server.ts`: `createWorkbenchServer({ projectDir, now?: () => Date })` → `{ handle(raw: unknown): Promise<WorkbenchResponse>; subscribe(listener): () => void; close(): Promise<void> }`. Unknown method or invalid params → `ok:false` with code `unknown_method` / `invalid_params`; a thrown handler → `internal`. Never echo stack traces.
- `src/transport-port.ts`: `servePort(server, port: { postMessage(m): void; onMessage(cb: (m: unknown) => void): void })`. It answers requests and forwards events. Electron's `MessagePortMain` and Node's `worker_threads` `MessagePort` are both adapted to this shape by their callers.
- `src/utility-entry.ts`: the Electron `utilityProcess` entry. It takes the project dir from argv, waits for `process.parentPort` to deliver one `MessagePortMain`, adapts it and serves on it. Do not import `electron` here; `process.parentPort` is a global in a utility process. Type it locally.
- `src/transport-http.ts`: `serveHttp(server, { staticDir?: string; token: string })` → `{ origin; close() }`. It is the browser-mode and test transport (ADR-0013 decision 2 calls it "a WebSocket"; we use HTTP POST plus Server-Sent Events, because Node core has no WebSocket server and this needs no dependency).
  - Bind only `127.0.0.1`, on an ephemeral port.
  - `POST /rpc` with header `Authorization: Bearer <token>`.
  - `GET /events?token=<token>` as SSE.
  - A wrong or missing token gets 401.
  - Static files from `staticDir` with a path-traversal guard, following the pattern of `tests/ui/src/server.ts`.
- `src/http-entry.ts`: a CLI (`node dist/http-entry.js --project <dir> --static <dir>`) that prints `origin` and token as JSON on one line. Used by tests and a future web mode.
- `node:test` tests next to the sources:
  - validators, both directions;
  - an unknown method and invalid params;
  - port transport over a Node `MessageChannel`;
  - HTTP: 401 without a token, an RPC round trip, SSE delivery of an event, a rejected traversal, and listening on 127.0.0.1 only.

### 2. `packages/workbench-app` (`@gentle-science/workbench-app`)
- **Exact dependencies, nothing else:** `electron@45.0.0`, `react@19.3.1`, `react-dom@19.3.1`, `@types/react@19.3.0`, `@types/react-dom@19.3.0`, `vite@8.3.5`. All are MIT; verify each with `npm view <pkg>@<v> license` and record it.
  - Use `pnpm add --save-exact` in this package. Allow Electron's install script in `pnpm-workspace.yaml` (`allowBuilds: electron: true`).
  - You may reach the npm registry and Electron's binary download (GitHub releases) for this install only.
  - Do not add `@vitejs/plugin-react` or any other plugin. Vite transforms TSX on its own.
- `src/main/main.ts` (Electron main, ESM):
  - Fork `workbench-server`'s `utility-entry` with `utilityProcess.fork`.
  - Create a `MessageChannelMain`. Send one end to the child and the other to the window's webContents (`webContents.postMessage("workbench:port", null, [port])`) after load.
  - `BrowserWindow` with `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity` left default, and the preload below.
  - Deny every permission request. Deny `window.open`, and prevent navigation away from the app's own file.
  - Load the Vite build over `file://`.
  - The project dir comes from `--project <dir>` or the env `WORKBENCH_PROJECT`, defaulting to the cwd.
  - When `WORKBENCH_TEST=1`, create the window with `show: false`, so tests never put a window on the desktop.
- `src/preload/preload.cts` → compiled to CommonJS, because a sandboxed preload cannot be ESM.
  - It receives the port and keeps it.
  - It exposes **only** `window.workbench = { request(method, params): Promise<result>; subscribe(listener): () => void }` through `contextBridge`.
  - Requests made before the port arrives are queued.
  - No other Electron or Node API is exposed.
- `src/renderer/` (React 19, Vite):
  - `index.html` with a strict CSP meta tag: `default-src 'self'`; no inline script, no `unsafe-eval`, and `connect-src 'self'`.
  - `src/renderer/transport.ts`: use `window.workbench` when present. Otherwise use an HTTP transport (fetch `/rpc` plus `EventSource('/events?token=…')`), with the token read from `location.hash` (`#token=…`) so it is never sent as a path.
  - `src/renderer/product.ts`: `export const PRODUCT_NAME = "Workbench";`, with a comment that the name is undecided and this is the one place to change it.
    - User-visible text must never contain "gentle-science" or "Gentle Science".
    - The npm package scope is fine.
  - The app shows one status screen: the product name in the title bar lockup, and "Connected · protocol 1 · <projectName>" after `app.info` answers. If the connection fails, it shows "Not connected" with the reason.
  - Styles come from the design tokens, imported directly from `docs/design/tokens.css` (one source of truth, never copied).
    - Light and dark follow `prefers-color-scheme`, and `?theme=light|dark` overrides it, the way `docs/design/mockups/theme.js` does.
    - No hard-coded colours.
  - Fonts: use the token font stacks. Do not add font packages. Note in `## Observed` that IBM Plex is not bundled yet.
  - `vite.config.ts`: `base: "./"`, output to `dist/renderer`.
- **TypeScript:**
  - main and preload use a composite project (Node types) referenced from the root `tsconfig.json`.
  - The renderer uses its own project (`lib` DOM, `jsx: react-jsx`, no Node types). The root `node_modules/.bin/tsc --build` must type-check the renderer too; use `emitDeclarationOnly` or a throwaway outDir if needed.
  - Scripts: `build` (tsc + vite build) and `start` (electron .).
- Add `packages/**/*.tsx` to `biome.json` `files.includes`.

### 3. Tests in `tests/ui` (Playwright, same style as `src/mockups.spec.ts`)
- A global setup builds the app once (`pnpm --filter @gentle-science/workbench-app build` or the equivalent), or fails with a clear message.
- **`src/app.spec.ts`, the headless integration test.** Start `serveHttp` from `workbench-server` in-process, serving `packages/workbench-app/dist/renderer`, with a temporary project dir.
  - Reuse `guardNetwork`. Open `/index.html#token=…` in both themes.
  - Assert that the status screen reads "Connected · protocol 1 · <name>".
  - Commit an aria snapshot (`aria/{light,dark}/app-shell.aria.yml`).
  - Require zero serious or critical axe violations, and no console errors or failed requests.
  - Assert that the visible text never contains "gentle".
  - Check that the static colours and tokens rules hold for the renderer CSS, reusing `checkCss`.
- **`src/electron.spec.ts`.** Run it once, in the light project only, and skip it in dark with a reason.
  - `_electron.launch` the built app with `WORKBENCH_TEST=1` and a temporary project.
  - Assert the round trip through preload → MessagePort → utility process: the screen shows "Connected" and `serverPid` differs from the main pid.
  - Assert that the renderer has no Node API: `typeof require`, `typeof process` and `typeof module` are `"undefined"`, and `Object.keys(window.workbench)` equals `["request", "subscribe"]`.
  - Assert that `contextIsolation` and `sandbox` are on, read from main through `electronApp.evaluate` on the window's `webContents.getLastWebPreferences()`.
  - The host has `DISPLAY=:0` and no Xvfb. First try a truly headless launch (for example `--ozone-platform=headless`) and record whether Electron 45 supports it. If it does not, rely on `show: false`. Record honestly in `## Observed` which one worked.

## Allowed edit surfaces

packages/workbench-server/**
packages/workbench-app/**
tests/ui/**
tsconfig.json
biome.json
package.json
pnpm-workspace.yaml
pnpm-lock.yaml
.gitignore
odd/tasks/workbench-shell.md

## Common rules

- **Read first:**
  - ADR-0013 decisions 1–4 (`docs/decisions/0013-desktop-workbench.md`) and ADR-0015;
  - `tests/ui/README.md` and `tests/ui/src/*.ts`;
  - `packages/driver` for the package and tsconfig pattern.
- **Test-first:** record the RED (the failing test output), then the GREEN.
- **No live model calls, no credentials, no remote execution.** Never read `~/.gentle-shell`, `~/.claude` or `~/.pi`.
- **Do not change any other package's source.**
- **Checks, all from the worktree root, before you return:**
  - `node_modules/.bin/tsc --build`;
  - `node --test` on `workbench-server`;
  - the tests/ui typecheck and its node tests;
  - `pnpm --filter @gentle-science/ui-tests exec playwright test src/app.spec.ts src/electron.spec.ts`. The old mockup spec has 22 known failures; do not touch them.
  - `node_modules/.bin/biome check .`, which must stay at 0 errors, 4 warnings and 2 infos.
- **Do not commit.** Fill `## Observed` below with:
  - what was built;
  - the RED and GREEN evidence;
  - each dependency with its version and license;
  - the headless finding;
  - what stays open.

  Return a summary of at most 1.5k tokens.

## Observed

**Built (2026-10-25, not committed).**
- `packages/workbench-server`: `protocol.ts` (version 1, `Methods` map, `parseRequest`/`isResponse`/`isEvent`, `WorkbenchBridge` type), `server.ts`, `transport-port.ts`, `utility-entry.ts`, `transport-http.ts`, `http-entry.ts`, `index.ts`; 19 `node:test` tests.
  - Additions beyond the spec: error codes `invalid_request` (bad envelope) and `closed` (after `close()`); `app.ping` also emits an `app.pinged` event stamped by the injected `now` (this is the event used by the SSE and Electron tests); HTTP refuses a foreign `Host` header (403, DNS-rebinding hygiene) and bodies over 1 MiB.
  - `package.json` exports `.`, `./protocol` and `./utility-entry`.
- `packages/workbench-app`: `src/main/main.ts`, `src/preload/preload.cts` (compiled to `preload.cjs`), `src/renderer/{index.html,main.tsx,App.tsx,app.css,theme.ts,transport.ts,product.ts,env.d.ts}`, `vite.config.ts`.
  - Four tsconfigs: a solution `tsconfig.json` plus `tsconfig.node.json` (main and preload, emits), `tsconfig.renderer.json` (DOM, `jsx: react-jsx`, no Node types, `emitDeclarationOnly` into `dist/.types`) and `tsconfig.tools.json` (types `vite.config.ts`). The root `tsc --build` type-checks all of them.
  - The renderer imports only types from `@gentle-science/workbench-server/protocol`, and the preload also type-only, with `resolution-mode: "import"`. It validates responses with a few inline lines instead.
  - The renderer imports without extensions (`./App`), because `moduleResolution: Bundler` does not allow `.ts` endings without `allowImportingTsExtensions`.
  - `workbench-app` depends on `@gentle-science/workbench-server` as `workspace:*` (needed to resolve the utility entry and the types).
- `tests/ui`: `src/global-setup.ts` (builds the app with `pnpm --filter … build`, throws a clear message on failure; wired in `playwright.config.ts`, so it also runs before the old mockup spec), `src/app.spec.ts` (3 tests × 2 themes), `src/electron.spec.ts` (1 test, light only), `aria/{light,dark}/app-shell.aria.yml`, and `@gentle-science/workbench-server` as a `workspace:*` devDependency.
- `tsconfig.json` references both packages; `biome.json` includes `packages/**/*.tsx`; `pnpm-workspace.yaml` has `allowBuilds: electron: true`.

**RED.**
- Server: before any source existed, `tsc -p packages/workbench-server` failed with `TS2307: Cannot find module './protocol.js'` (also `./server.js`, `./transport-port.js`, `./transport-http.js`) in all four test files.
- App: `pnpm --filter @gentle-science/ui-tests exec playwright test src/app.spec.ts src/electron.spec.ts` failed in global setup with `Building @gentle-science/workbench-app failed (exit 1) … error TS6053: File '…/packages/workbench-app/tsconfig.json' not found`.
- The first run of the finished app spec failed only on `A snapshot doesn't exist at aria/light/app-shell.aria.yml, writing actual.` (and dark). I read the written files before committing them: `banner: Workbench`, `main` with a `Status` heading and `status: Connected · protocol 1 · ledger-fixture`.

**GREEN (all from the worktree root).**
- `node_modules/.bin/tsc --build` → exit 0.
- `node --test dist/*.test.js` in `packages/workbench-server` → 19 pass, 0 fail.
- `pnpm --filter @gentle-science/ui-tests typecheck` → exit 0; `… test` (node tests) → 8 pass.
- `pnpm --filter @gentle-science/ui-tests exec playwright test src/app.spec.ts src/electron.spec.ts` → 7 passed, 1 skipped (electron in the dark project, with a reason).
- `node_modules/.bin/biome check .` → 0 errors, 4 warnings, 2 infos (the baseline; my two new `noNonNullAssertion` warnings were fixed).
- The old mockup spec was not run and not touched.

**Dependencies (exact pins; `npm view <pkg>@<v> license`).** electron 45.0.0 MIT; react 19.3.1 MIT; react-dom 19.3.1 MIT; @types/react 19.3.0 MIT (dev); @types/react-dom 19.3.0 MIT (dev); vite 8.3.5 MIT (dev). Installed with `pnpm add --save-exact`. Their transitive packages (rolldown, lightningcss, `@electron/get` and so on) appear in `pnpm-lock.yaml`; I did not audit their licenses.
- Electron 45.0.0 has no install script in its `package.json`, so `allowBuilds: electron: true` is harmless but did nothing; `pnpm rebuild electron` did not fetch the binary either. I ran `node install.js` inside the package once to download `dist/` (Electron's GitHub release). A fresh checkout needs the same step.

**Headless finding.**
- `--ozone-platform=headless` **works in Electron 45.0.0**. The window never connects to a display server (no Wayland/X11 bindings in the log), and the Electron spec passes with `DISPLAY` and `WAYLAND_DISPLAY` unset and `XDG_RUNTIME_DIR` pointed at an empty directory.
- `show:false` alone is **not** enough: in that same environment without the flag, the launch exits with code 1. With a display present (this host has Wayland, so Electron uses it natively and `DISPLAY=:0` is irrelevant) `show:false` alone passes.
- The spec therefore passes `--ozone-platform=headless` on Linux and relies on `WORKBENCH_TEST=1` / `show:false` elsewhere (macOS and Windows are untested).
- The sandbox ran enabled (no `--no-sandbox`), and the ESM utility entry worked with `utilityProcess.fork`.
- `webContents.getLastWebPreferences()` exists at runtime but not in Electron's typings; the spec casts it locally.

**Left open.**
- IBM Plex is not bundled yet, so the token font stacks fall back to system fonts (`system-ui`).
- The Electron spec only ran on this Linux host, in the light project, against an unpackaged app (no installer, no ASAR).
- Nothing is wired to the real ledger, library or driver; the server has only `app.info` and `app.ping`.
- The HTTP transport token appears in the SSE query (`/events?token=`) because `EventSource` cannot set headers; `/rpc` uses the header.
- `tests/ui/README.md` does not yet describe the app specs or the build in global setup.
- This worktree also contains changes by another session that I did not make (`docs/decisions/0013-…`, `docs/design/mockups/*`, `packages/library`, `packages/harness`, other `odd/tasks/*`); I left them alone.
