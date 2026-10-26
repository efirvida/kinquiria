# T8b: the Manuscript view (ADR-0013 decisions 4, 5, 7 and 20)

The visual source of truth is `docs/design/mockups/manuscript.html`, plus `manuscript-comment.html` for the review cards. Do not edit them. The data comes only from the server methods `manuscript.list`, `manuscript.read`, `manuscript.save`, `manuscript.proposals`, `manuscript.decide` and `manuscript.build`, and the `manuscript.changed` event. Read `packages/workbench-server/src/methods.ts` and `odd/tasks/workbench-server-manuscript.md` `## Observed`. Reuse the shell, hooks, `Icon`, routing, CSS approach and `APP_ROUTE` of the existing views.

## Dependencies

These five are named in ADR-0013 decision 5. They are all MIT; confirm each with `npm view <pkg>@<v> license`. Add them with `pnpm add --save-exact` in `packages/workbench-app`, and nothing else:

| Package | Version |
| --- | --- |
| `@codemirror/state` | 6.7.6 |
| `@codemirror/view` | 6.43.15 |
| `@codemirror/language` | 6.13.1 |
| `@codemirror/legacy-modes` | 6.5.5 |
| `@codemirror/commands` | 6.11.1 |

Highlighting uses the MIT `stex` legacy mode, never Overleaf's grammar or `codemirror-lang-latex`, both of which are AGPL (decision 5). You may reach the npm registry for these five only.

## Build it

- **Route `#/manuscript`**, with an activity bar entry *Manuscripts*.
  - Side panel: the manuscript list and the outline of the open file. Clicking a section moves the editor there.
- **Editor.**
  - CodeMirror 6 with `stex` highlighting.
  - Colours come from the `--syn-*` tokens through a CodeMirror theme built from CSS variables, never hard-coded.
  - Line numbers, Plex Mono through the token stack, and an accessible name.
  - The editor holds the file exactly as it is on disk.
- **Save.**
  - Ctrl+S and a *Save* button call `manuscript.save` with the base revision.
  - **On a conflict, keep the person's text.** Show a warning card: *The file changed outside the app*, with *Reload theirs* and *Keep mine (overwrite)*. The second saves with the current revision taken from `error.data.revision`.
  - **Preserve `error.data`.** `transport.ts` and the preload drop it today: they rebuild the error from the code and message only. Carry `code`, `message` and `data` on a typed error object in both. Make it the smallest change, test it, and keep `window.workbench` at exactly `request` and `subscribe`.
- **Review side panel: agent proposals.**
  - Each proposal is an indigo *Agent proposes* card, the identity's proposal card, with the diff and *Accept* and *Reject*.
  - A stale proposal shows *Stale: the file changed since it was proposed* and cannot be accepted.
  - Accepting or rejecting opens an in-app confirmation (`role="alertdialog"`), then calls `manuscript.decide` with `confirmed: true`.
  - **The editor never applies a proposal itself.** The file changes only through the server, and the view reloads on `manuscript.changed`.
  - Ghost widgets inside the editor are optional. If you do not build them, list them as not built.
- **PDF side.**
  - *Build* calls `manuscript.build`. The result area says *TeX toolchain not available in this build* with the reason (decision 20), as visible text and not an empty pane.
  - The PDF preview pane shows that state.
- **Context menu.** The native `Menu.popup` (decision 5) is not built here. List it as open.

## Tests (RED then GREEN)

- **`tests/ui/src/manuscript.spec.ts`.** Use the fixture project, which has `manuscript/main.tex` and two proposals, one fresh and one stale. In both themes:
  - aria snapshots of the editor with the outline and the proposals panel, and of the conflict card;
  - zero serious or critical axe violations;
  - links resolve;
  - the static colours and tokens rules hold;
  - no console errors.
- **Behaviour.**
  - Type and save, and the file on disk changes.
  - An outside write, then a save, shows the conflict card; *Keep mine* overwrites and *Reload theirs* replaces the text.
  - Accept the fresh proposal through the dialog, and the editor shows the change.
  - The stale proposal cannot be accepted.
  - Build shows the unavailable state.
  - Outline navigation works by keyboard.
- **Contract:** add `manuscript.contract.spec.ts`.
- **Unit test** for the error `data` preservation in the transport, in tests/ui or as a small node test in workbench-app.

## Allowed edit surfaces

packages/workbench-app/**
tests/ui/src/manuscript.spec.ts
tests/ui/src/manuscript.contract.spec.ts
tests/ui/src/library-app.ts
tests/ui/aria/**
pnpm-lock.yaml
odd/tasks/workbench-manuscript-view.md

## Checks

From the worktree root:

- `node_modules/.bin/tsc --build`;
- `pnpm --filter @gentle-science/ui-tests typecheck`;
- `pnpm --filter @gentle-science/ui-tests exec playwright test` on every app spec (`app`, `library`, `files`, `agent`, `discover`, `manuscript`, every `*.contract.spec.ts` and `electron`), all passing;
- `node_modules/.bin/biome check .`, which must stay at 0 errors, 4 warnings and 2 infos;
- a build of `workbench-app` alone with the five packages present.

## Rules

- No network beyond those five installs. No models and no credentials.
- Never run `git stash`.
- Keep tool output short.
- Do not commit.
- Fill `## Observed`, with each dependency's version and license.

## Observed

- Built: route `#/manuscript` and the *Manuscripts* activity entry (`views/manuscript/*`, `styles/manuscript.css`), CodeMirror 6 with `stex` highlighting, Save and Ctrl+S with the base revision, the conflict card, the Review dock with indigo *Agent proposes* cards and the `alertdialog` confirmation, Build with the unavailable state in the PDF pane, outline navigation by keyboard (arrows, Home, End, Enter).
- Dependencies, exact pins, all MIT (`npm view` and the installed `package.json` agree): `@codemirror/state` 6.7.6, `@codemirror/view` 6.43.15, `@codemirror/language` 6.13.1, `@codemirror/legacy-modes` 6.5.5, `@codemirror/commands` 6.11.1. Their transitives, all MIT: `@codemirror/streamparser` 6.0.0, `@lezer/common` 1.5.4, `@lezer/highlight` 1.2.5, `@lezer/lr` 1.4.11, `@marijn/find-cluster-break` 1.0.4, `crelt` 1.0.7, `style-mod` 4.1.4, `w3c-keyname` 2.2.8. Nothing else was fetched. No `@lezer/highlight` import: colours are marks by `stex` node name (`tagName`, `bracket`, `comment`, `keyword`/`number`/`variableName.special`) with `--syn-*` in the theme.
- Two findings that changed the design:
  - The page CSP is `style-src 'self'`, and CodeMirror writes a `<style>` element: three CSP console errors and an unstyled editor. The editor now mounts in an open shadow root, where style-mod adopts a constructable stylesheet (allowed). Custom properties inherit through it, so the tokens still apply. Consequence: tests read the cursor through `shadowRoot.getSelection()`.
  - Electron's context bridge rebuilds an `Error` from its message alone, so `code` and `data` set on an `Error` in the preload never arrived (seen live: `code` undefined). The preload now rejects a plain `{ code, message, data? }`, and `withTypedRefusals` in `transport.ts` turns it into the same `WorkbenchRequestError` the browser transport throws. `window.workbench` is still exactly `request` and `subscribe` (asserted in unit and Electron tests).
- The editor holds the file as it is on disk: the line break is fixed per file (`\r\n` only when every break is one, else `\n`, so stray CRs stay as text), tested with a CRLF file saved back as CRLF.
- Behaviour choices: an outside change while nothing is unsaved reloads the editor; while unsaved it raises the conflict card at once and the text is kept. Opening another file with unsaved text asks first (in-app alertdialog). After Save and the card buttons, focus returns to the editor (a disabled button drops it). A proposal with `inputsChanged` is shown stale (the status only turns `stale` after a decision) and has Reject only. Proposals sort fresh first, then stale, then by what they change, so snapshots are stable.
- Snapshots: new `manuscript-editor` and `manuscript-conflict` in both themes. The *Manuscripts* link is added by hand to the 26 existing app snapshots that list the activity bar (13 names x 2 themes); the 26 mockup snapshots are untouched. `APP_ROUTE` in `library-app.ts` now accepts `manuscript`.
- Tests: `manuscript.spec.ts` (15 tests, includes a real-Electron one that skips in dark), `manuscript.contract.spec.ts` (1), and node tests in `packages/workbench-app/test` (`transport.test.ts`, `preload.test.ts`, 8 tests; `pnpm --filter @gentle-science/workbench-app test`, plus `tsconfig.test.json` for their types).
- RED: the view was written before its specs, so there was no failing-first run. RED is shown by mutation, each caught by exactly the test named: transport drops `data` (3 node tests fail); preload drops `data` (1 fails); Keep mine without the conflict revision; `confirmed: false`; no `lineSeparator`; stale Accept enabled (1 Playwright failure each). The first spec runs also failed for real reasons that led to the findings above (CSP errors, proposal order, `inputsChanged`).
- GREEN: `tsc --build` clean; ui-tests typecheck clean; `biome check .` 0 errors, 4 warnings, 2 infos; `workbench-app` alone builds (`vite build`) with the five packages; app node tests 8/8, ui-tests node tests 8/8. Playwright, the listed specs: 180 passed, 4 skipped. Full run: 222 passed, 4 skipped, 22 failed, all 22 in `mockups.spec.ts` (the known old-mockup axe findings, untouched). Before: 191 passed, 3 skipped; +31 passed, +1 skipped. Stable over repeated runs.
- Not built / open: ghost widgets inside the editor (proposals are cards in the dock only); the native `Menu.popup` context menu (decision 5); comments, notes, the Claim tab and tracked changes of the mockup; SyncTeX and a real PDF (no toolchain, by design); a way to create a `.tex` file; the status-bar build and proposal items. Bundle is 628 kB, the CodeMirror share of which is code-splittable later.
- Not done: no commit.
