# T9b: the Map view, editable JSON Canvas (ADR-0013 decisions 8 and 15)

The visual source of truth is `docs/design/mockups/map.html` with `map-canvas.js`; do not edit them. The data comes only from the server methods `map.list`, `map.read`, `map.save` and `map.create`, and the `map.changed` event. Read `packages/workbench-server/src/methods.ts` and `odd/tasks/workbench-server-map.md` `## Observed`. Reuse the shell, hooks, `Icon`, routing, CSS approach and `APP_ROUTE` of the existing views.

## Dependency

`@xyflow/react` **12.12.0** (MIT), named in ADR-0013 decision 15, which says canvases are HTML, not WebGL, so that their text stays editable and accessible.

- Add it with `pnpm add --save-exact` in `packages/workbench-app`, and nothing else.
- Confirm the license with `npm view @xyflow/react@12.12.0 license`.
- List any transitive packages it brings in `## Observed`. Do not audit them, only list them.

## Build it

- **Route `#/map`**, with an activity bar entry *Maps and notes*. The side panel lists the maps and offers *New map…*, which calls `map.create`.
- **Canvas.** xyflow over the JSON Canvas data, with no other format.
  - **Text nodes** are editable cards, with wikilinks rendered as teal links. An unresolved link is dashed, and an `unchecked` one has a note saying it is unchecked.
  - **File nodes** show their embed:
    - a note shows its title, excerpt and, when anchored, the quote strip with *Open in reader — not yet available*;
    - a missing file shows *Missing: <path>*, with an icon and words;
    - an image is shown as an image.
  - **Groups** are labelled regions. **Edges** carry their labels.
  - The theme comes from tokens. Node colours `"1"`–`"6"` map to the `--series-*` tokens, plus a label, never colour alone.
- **Editing is a person's edit.**
  - Move a node, edit its text, add a text node, connect two nodes and delete with Delete.
  - Every edit marks the map unsaved.
  - *Save* (Ctrl+S) calls `map.save`. On a conflict, show the same card as Manuscript: *Reload theirs* / *Keep mine*, using `error.data.revision`.
  - Unknown keys must survive: load, edit and save keep them. Test it.
- **Keyboard and accessibility.**
  - Every node is focusable, with Tab order and arrow-key moves.
  - An off-canvas *Nodes* list gives the same content as a linear list, so the map can be read and edited without the canvas.
  - axe must be clean. If an xyflow internal violates a rule, fix it through its props or an `aria-*` override. Never disable an axe rule. If a violation cannot be fixed, list it in `## Observed` and stop.
- **Agent proposals for nodes are not built** (the server has none). Hide that UI.

## Tests (RED then GREEN)

- **`tests/ui/src/map.spec.ts`**, over the fixture project, which has `maps/fatigue.canvas`. In both themes:
  - aria snapshots of the map, with the nodes list;
  - zero serious or critical axe violations;
  - links resolve;
  - the static colours and tokens rules hold;
  - no console errors.
- **Behaviour:**
  - edit a text node and save, and the file on disk changes while unknown keys are preserved;
  - add a node and an edge;
  - delete by keyboard;
  - a conflict shows the card;
  - the missing-file node reads *Missing*;
  - a wikilink to a fixture reference opens that reference in `#/library`.
- **Contract:** add `map.contract.spec.ts`.

## Allowed edit surfaces

packages/workbench-app/**
tests/ui/src/map.spec.ts
tests/ui/src/map.contract.spec.ts
tests/ui/src/library-app.ts
tests/ui/aria/**
pnpm-lock.yaml
odd/tasks/workbench-map-view.md

## Checks

From the worktree root:

- `node_modules/.bin/tsc --build`;
- `pnpm --filter @gentle-science/ui-tests typecheck`;
- `pnpm --filter @gentle-science/ui-tests exec playwright test` on every app spec (`app`, `library`, `files`, `agent`, `discover`, `manuscript`, `map`, every `*.contract.spec.ts` and `electron`), all passing;
- `node_modules/.bin/biome check .`, which must stay at 0 errors, 4 warnings and 2 infos.

## Rules

- No network beyond the one install. No models and no credentials.
- Never run `git stash`.
- Keep tool output short.
- Do not commit.
- Fill `## Observed`.

## Observed

- **Built:** route `#/map` and the *Maps and notes* activity entry (after Library, as in the mockup); `views/map/*`, `styles/map.css`. Side panel with the map list and *New map…* (a dialog, `maps/<name>.canvas`). The canvas is xyflow with text, file, link and group nodes, labelled edges, an off-canvas *Nodes* list with a *Connections* list in the dock, *Save* and Ctrl+S, and the Manuscript `ConflictCard` fed by `error.data.revision`. `goReference` in `route.ts` hands a wikilink's reference to the Library, which opens it on mount.
- **Dependency:** `@xyflow/react` **12.12.0**, exact pin, **MIT** (`npm view` agrees). `pnpm add` brought 20 packages, the library included. Transitives, listed and not audited: `@xyflow/system` 0.0.83, `classcat` 5.0.5, `zustand` 4.5.7, `use-sync-external-store` 1.7.0 (all MIT); `d3-color` 3.1.0, `d3-dispatch` 3.0.1, `d3-drag` 3.0.0, `d3-interpolate` 3.0.1, `d3-selection` 3.0.0, `d3-timer` 3.0.1, `d3-transition` 3.0.1, `d3-zoom` 3.0.0 (ISC); `d3-ease` 3.0.1 (BSD-3-Clause); `@types/d3-color` 3.1.3, `-drag` 3.0.7, `-interpolate` 3.0.4, `-selection` 3.0.12, `-transition` 3.0.9, `-zoom` 3.0.9 (MIT). Nothing else was fetched. Bundle: main JS 633 kB (628 before), map chunk 198 kB.
- **CSS: xyflow's stylesheet is used unchanged (ARCHITECTURE P11: nothing patched).**
  - `MapCanvas.tsx` imports `@xyflow/react/dist/base.css` as it ships, through Vite, so no `<style>` is injected. A first version rewrote two of its colours at build time; that plugin is gone and `vite.config.ts` is as it was.
  - The map view is loaded with `React.lazy`, so xyflow and its stylesheet are their own chunks (`MapShell-*.js`, `MapShell-*.css`, 13.6 kB, byte for byte `base.css`). The main bundle keeps passing the colour rules of every other spec, which I may not edit, and the main JS is 633 kB, down from the 828 kB of the first version.
  - `base.css` has two literal colours (`color: #999`, `border: 1px solid #fff`), in rules this app never renders: the attribution link and the resize handle. It also reads about 30 `--xy-*` variables it never defines. `map.css` sets every one of them, to tokens, so xyflow's own defaults never render.
  - `map.spec.ts` now holds *our* CSS to the colours and tokens rules (the built stylesheets that are not the vendor's, and all our source `.css`) and checks the vendor side differently:
    - the served vendor stylesheet contains `base.css` byte for byte, and its rules are not mixed into ours;
    - every `--xy-*` that `base.css` reads, other than its own `-default` fallbacks, is set in `map.css`, and every value we set holds no literal colour.
    - Mutation: deleting `--xy-edge-stroke` from `map.css` fails that test, by name.
  - **Attribution:** `proOptions.hideAttribution` is on. It is an external link and this app shows none. The library is MIT, which permits it; xyflow's docs ask Pro subscribers to hide it, so this is noted for the owner.
- **Behaviour choices:**
  - *Unsaved* is a comparison of what would be saved with what is on disk, so moving a card back clears it. Selection and measuring do not mark anything.
  - Positions are rounded to whole numbers on save (the validator wants integers). New ids are 16 hex digits.
  - Unknown keys survive by construction: each node's and edge's file object lives whole in `data`, and only position, text and new items are written. Tested in the browser (top-level, node and edge keys) and in `test/canvas.test.ts`.
  - An edge with no side in the file is drawn between the facing sides, and written back without sides. A new edge, dragged or made from the list, gets sides.
  - xyflow's keyboard model: Tab to a card, **Enter selects it**, arrows move it (5 px), Delete removes it and its edges. Double-click edits a text; the Nodes list edits it by keyboard.
  - After a save, if the file reads back as sent, the embeds and links are refreshed from it. Until then a wikilink in an edited text reads *unchecked*.
  - Opening another map with unsaved work asks first. The `ReactFlow` is keyed by map, so it fits the view for each.
  - A new text node lands at the canvas centre, moved 24 px along while a card is already there.
  - Zoom and *Add text node* are my own buttons in two `Panel`s with `role="group"`. I did not use xyflow's `Controls`, whose panel is a role-less `div` with `aria-label`. **That was avoided by design, not measured with axe.**
  - The image embed reads the bytes with `files.read`. **No fixture has an image, so that path was not run.**
- **Not built / open:**
  - agent proposals for nodes (the server has none), hidden, and a test asserts no *Agent proposes* or Accept/Reject;
  - the Notes list of the mockup, claim/reference/figure node kinds, the minimap, the context menu, the group, reference and claim tools, node resizing, editing an edge label or a group label, a colour picker, re-connecting an edge;
  - a link node's URL is shown as text, not opened;
  - *Open in reader* says *not yet available*;
  - the ledger lookup for `[[C-004]]` (the server marks it unchecked);
- **Snapshots:** new `map-view` in both themes. The *Maps and notes* link was added by hand to 30 existing files (26 app snapshots, as before, plus `manuscript-editor` and `manuscript-conflict` in both themes). Only that link, 2 lines each. `APP_ROUTE` in `library-app.ts` accepts `map`.
- **Tests:** `map.spec.ts` 19 tests (18 plus one real-Electron test, skipped in dark, that loads the lazy chunk and its stylesheet over `file://`), `map.contract.spec.ts` 1, and 12 new node tests in `packages/workbench-app/test/canvas.test.ts` (the app has 20 node tests now).
- **RED:** before any view code. `pnpm --filter @gentle-science/workbench-app test`: `ERR_MODULE_NOT_FOUND` for `views/map/canvas.ts`. Playwright `map.spec.ts` and `map.contract.spec.ts`, light: 19 failed, 0 passed, against the old build (the route fell back to the Library). Not done: mutation checks of the behaviours.
- **GREEN:** `tsc --build` clean; ui-tests typecheck clean; `biome check .` 0 errors, 4 warnings, 2 infos; `vite build` builds the app alone. App node tests 20/20, ui-tests node tests 8/8. Playwright, every app spec, `*.contract` and `electron`: 219 passed, 5 skipped, 0 failed. Full run: 261 passed, 5 skipped, 22 failed, all 22 in `mockups.spec.ts`, untouched.
- **Not done:** no commit. No pushes.
