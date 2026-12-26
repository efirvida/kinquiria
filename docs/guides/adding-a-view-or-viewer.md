# Adding a view or a viewer

A **view** is a place of the application reached by a route: Library, Notes, Claims. A **viewer** opens one
kind of file inside Files: a CSV grid, the manuscript editor, the HDF5 browser.

Both follow the same first rule.

## The mockup comes first

`docs/design/mockups/` holds a static HTML page for every screen, with its CSS and scripts. The mockup is the
specification of the screen, in what it does and in how it looks.

- Open the mockup in a browser (`docs/design/mockups/index.html` links to all of them; add `?theme=dark` or
  `?theme=light` to force a theme).
- Before writing code, list every region, control, label, state, key binding and menu the mockup has.
- Build each of them with the mockup's markup, class names, text and icons. The application imports the
  mockups' stylesheets (`packages/workbench-app/src/renderer/app.css`), so the same class names give the same
  look.
- Build nothing the mockup does not have. If the screen needs something more, the mockup is changed first,
  as its own reviewed change. A mockup is never edited only to make a test pass.
- Draw nothing that does not work (ADR-0075). An element whose function is not built is left out, and named
  in `tests/ui/parity-allowlist.json`. An element that is built but cannot work now (no network, no model,
  a read-only file) is drawn unavailable, with the reason in words.
- A difference from the mockup needs a decision record in `docs/decisions/` that names the element.

## Adding a view

Paths are under `packages/workbench-app/src/renderer/`. The example is Claims (`views/ledger/`).

1. **Route.** Add the route to the `Route` type and the `HREF` table in `route.ts`:

   ```ts
   ledger: "#/ledger",
   ```

2. **Component.** Create `views/<name>/<Name>Shell.tsx`. `views/ledger/LedgerShell.tsx` is a compact
   example. Take data with `useRequest`, reload on events with `useEvent`
   ([Adding a server method](adding-a-server-method.md)).
3. **Mount it.** `App.tsx` chooses the view from the route. Add the case there. A view with a heavy
   dependency is loaded with `lazy(() => import(...))`, as the map and the analysis views are.
4. **Activity bar.** A top-level place is an entry of `ENTRIES` in `ui/ActivityBar.tsx`. Most new screens
   are pages of an existing place and are listed in that entry's `active` routes instead.
5. **Text.** Every visible string goes through the Lingui macros; then run `i18n:extract` and write the
   Spanish ([Translations](translations.md)).
6. **Shared pieces.** Menus, dialogs, tabs, splitters, the text editor and the icons are in `ui/`. Use them.
   What views and viewers both need has its own folder: `outputs/` (what a cell gave), `pdf/` (the pages of a PDF and its
   passages) and `setup/` (what is installed when it is needed). A view can use a viewer; a viewer never uses a view, and
   the shared folders use neither: `test/renderer-folders.test.ts` keeps it so.
7. **Styles.** Use the mockup's stylesheet. If the view's mockup has a new CSS file, import it in `app.css`.
   A selector has its rules in one of the mockups' stylesheets only: `test/mockup-styles.test.ts` fails when two of them name it.
   Colours come only from the custom properties of `docs/design/tokens.css`; a test rejects a literal colour.

## Adding a viewer

A viewer is a folder under `viewers/` and one entry in `viewers/index.ts`, the only list of viewers. The
example is the HDF5 viewer.

1. **The format must exist.** A viewer opens one or more format ids of `@kinquiria/formats`
   ([Adding a file format](adding-a-file-format.md)).
2. **The component.** `viewers/hdf5/Hdf5Viewer.tsx` has a default export that takes `ViewerProps`
   (`viewers/types.ts`):

   ```ts
   export interface ViewerProps {
     document: DocumentHandle;   // the open file: path, format, text, revision, save()
     host: HostApi;              // what Files offers: menus, status bar, opening other files
     goTo?: GoTo | undefined;
   }
   ```

   A viewer edits the shared `document` buffer and lets the host save it; it keeps no private copy. It
   draws only its body: toolbar buttons, menu rows, status-bar items and side-panel sections are
   contributed to the host with `useContribution` (`viewers/shared/useContribution.ts`).
3. **The entry.** In `viewers/index.ts`:

   ```ts
   {
     id: "hdf5",
     label: () => i18n._(msg`Tables`),
     formats: ["hdf5"],
     priority: 10,
     scrolls: true,
     describe: ({ read }) => ({ kind: "HDF5", size: formatBytes(read.bytes) }),
     load: () => import("./hdf5/Hdf5Viewer"),
   },
   ```

   `load` is a dynamic import, so the viewer's code is fetched only when such a file is opened. When two
   viewers open the same format, the higher `priority` is the default and the others appear under "Open as".
4. **The default.** `DEFAULT_VIEWERS` in `packages/formats/src/associations.ts` names the viewer a format
   opens in. A project can override it by glob in its `project.yaml`.
5. **Data beyond the file's text.** If the viewer needs more than `files.read2` returns, add server methods
   for it, as `hdf5.tree` and `hdf5.window` do.

## Prove it against the mockup

A screen is done when all of these hold.

1. **The parity gate passes for it.** Add the screen to the map in `tests/ui/src/parity.spec.ts`:

   ```ts
   { screen: "notebook", mockup: "notebook.html", route: "#/notebook" },
   ```

   A state of the mockup reached by its URL hash is a further entry with `mockupHash`, and a helper file
   (`tests/ui/src/<name>-parity.ts`) says how a person reaches the same state in the application. Then:

   ```sh
   pnpm --filter @kinquiria/ui-tests exec playwright test src/parity.spec.ts -g "parity notebook"
   ```

2. **You looked at it.** Open the application and the mockup side by side, in light and in dark, and
   compare. The gate checks structure, not appearance.
3. **Its behaviour is tested.** Add or extend `tests/ui/src/<name>.spec.ts` with the journeys a person makes
   on the screen ([Testing](testing.md)).
