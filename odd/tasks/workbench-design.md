# T2: mockups for several libraries (#191) and the folder-of-PDFs import (#190)

The spec is ADR-0013 **decisions 18 and 19** (`docs/decisions/0013-desktop-workbench.md`, section "Libraries and import"). Read them first; they are the design. Build two new static mockup pages that illustrate them, in exactly the style of the existing ones.

## Pages

1. **`docs/design/mockups/library-manager.html` and `library-manager.css`.**
   - Start from the shell of `library.html`: title bar, activity bar with Library current, side panel, main area and dock. Show:
     - **Side panel:** the *Libraries* section as the switcher. The first entry is *All libraries in the path*, then three libraries in path order:
       - `thesis` (Ready, 214);
       - `lab-shared` (Ready, read-only lock, 1,032);
       - `personal` (Missing, with an icon and the word).

       Then a *Manage libraries…* button.
     - **Main area:** a tab bar with a **Libraries** tab (selected) and a **Same work** tab.
       - The Libraries tab holds the registered-libraries table (name, id, location, sources, state, position in this path), with the actions of decision 18. It also holds the **This project reads, in order** pane:
         - rows with a drag handle and *Move up* / *Move down* buttons;
         - a read-only switch (thumb position plus label) and a share select;
         - the *recorded, not enforced* note;
         - *Add a library to the path*;
         - the precedence sentence;
         - *Save path*.
       - Also include a small section, or a second static state, showing the **Same work** comparison: one group with records from `thesis` and `lab-shared` side by side, differing fields marked *differs* with an icon, *Open* on each, and *Copy into another library…* marked *not yet available* (decision 18).
     - **Dock:** keep the Agent / Reference tabs pattern. The Reference panel shows the qualified reference `thesis:S-0012` with a copy button.
     - Somewhere visible, a **Library** column chip in a small reference table excerpt, to show the per-source label.
2. **`docs/design/mockups/folder-import.html` and `folder-import.css`.**
   - The same shell, with an **Import · papers/** tab in the main area. Show the three stages as three stacked sections:
     - **Setup:** folder path, destination library select, the *Look up DOIs online* switch (off, with a note that it needs a network grant), and the pre-count;
     - **Progress:** a teal app progress bar, *File 18 of 52*, the current file, running counts, *Cancel*, and the note on what cancel and resume do;
     - **Review:** the summary line with the denominator; status filter chips with counts; and a table, one row per file, with at least one row of each of the six outcomes and their exact labels from decision 19:
       - `ambiguous`, shown expanded, with two candidates and the actions marked *not yet available*;
       - `unidentified`, with a DOI/title field marked *not yet available*;
       - `failed`, with a reason and *Retry*;
       - `skipped_known`, with a link to the existing source.
   - The dock's Reference panel shows the *Full text* block with *Imported from `papers/smith2019.pdf` · import I-0007 · 2026-10-25* and the *Searchable* label.
3. **`docs/design/mockups/index.html`:** add both pages to the map, under "Read and cite", with a one-line description each, in the existing format.

## Rules (the suite in `tests/ui` enforces them)

- **Tokens and markup:**
  - only tokens from `docs/design/tokens.css` and the classes of `mockup.css`;
  - no hard-coded colours anywhere, including inline styles and fallbacks;
  - every `var()` must be defined;
  - copy the icon `<symbol>`s you use into the page, since every `<use href="#…">` must resolve;
  - classic scripts only, no `type="module"`, and include `theme.js` the same way the other pages do.
- **Accessibility must be clean.** These pages must have **zero serious or critical axe violations in light and dark**. The existing mockups fail on:
  - `color-contrast`;
  - `aria-required-children` (a `role="tree"` or `tablist` whose children are not treeitems or tabs);
  - `aria-allowed-attr` (for example `aria-selected` on a `tr` without a grid role);
  - `aria-hidden-focus`;
  - `scrollable-region-focusable` (a scrolling region needs `tabindex="0"` and a label).

  Do not copy those patterns. Use `aria-current` or a real `role="grid"` for selected rows. Give a focusable label to each scroll region, and keep faint ink off sunken surfaces.
- **States:** state never only by colour. App state is teal or neutral, warnings use the inconclusive tokens and errors the refuted tokens (`docs/design/identity.md`, "Patterns the pages define").
- **Copy:**
  - no product name in new copy except the title-bar lockup, copied as it is from `library.html`;
  - never name internal agents or postures.
- **Do not edit any existing mockup** except `index.html`.

## Checks

From `/home/efirvida/Desktop/dev/gs-wt/workbench`:

```sh
pnpm --filter @gentle-science/ui-tests exec playwright test src/mockups.spec.ts \
  --grep "library-manager|folder-import|index.html" --update-snapshots=none
```

With `none`, the aria snapshot steps fail as *missing* and nothing is written under `tests/ui/aria/`. That is expected; the parent writes the snapshots. Every other step must pass in both projects: axe, links and icons, static colours and tokens, and no console errors.

## Allowed edit surfaces

docs/design/mockups/library-manager.html
docs/design/mockups/library-manager.css
docs/design/mockups/folder-import.html
docs/design/mockups/folder-import.css
docs/design/mockups/index.html
odd/tasks/workbench-design.md

## Observed

Run on 2026-10-25, `tests/ui` `mockups.spec.ts`, `--grep "library-manager|folder-import|index.html" --update-snapshots=none`, both projects.

| Page | light | dark |
| --- | --- | --- |
| `library-manager.html` | axe, links and icons, static colours and tokens, no console errors: pass. Aria snapshot: missing (expected). | same |
| `folder-import.html` | same | same |
| `index.html` | all steps pass (the existing snapshot still matches) | same |

- **Command deviation.** The spec's command could not run as written. `tests/ui/playwright.config.ts` gained a `globalSetup` from the other worker that builds `@gentle-science/workbench-app`, and that build fails (`packages/workbench-app/tsconfig.json` not found). I did not build that package. I ran the same specs with an equivalent config outside the repo (`/tmp/gs-t2/pw.config.mjs`: same viewport, projects and snapshot path, no `globalSetup`, report in `/tmp`). Nothing was written under `tests/ui/`.
- **Same work tab.** The default state shows the Libraries tab. I also ran the checks once with the Same work tab selected and then restored the page: it is clean in both themes too. `library-manager.html#same-work` opens that tab.
- **Pages.** The new pages load `library.css` for the dock classes, and `folder-import.html` also loads `library-manager.css` for the switcher (`.lib-row`, `.st.is-warn`).
- **Not seen.** No screenshot was taken, so the layout was checked by reading the CSS, not by eye.
- **Left for the parent.** The aria snapshots of the two new pages are not written.
