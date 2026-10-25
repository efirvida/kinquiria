# Playwright checks over the static mockups (#188)

Implement issue **#188** (ADR-0015 decision 6) over `docs/design/mockups/`. **Do not edit the mockups.** If a check fails because of a mockup, record it as a finding in `## Observed`, with the file and the rule.

- **The one dependency set:** `@playwright/test` and `@axe-core/playwright`, pinned exactly, in a new private workspace package `tests/ui`. You may download the Chromium browser with `npx playwright install chromium`.
- **Serving:** a tiny static server written in the test setup, with no extra dependency, serves the mockups on 127.0.0.1. **The test run makes no network request outside it:** route-intercept and fail any other request. The CDN modules the mockups load (CodeMirror, ECharts and others; find them in the HTML) are served from **pinned local fixtures in `tests/ui/fixtures/`, verified by sha256**. Download those fixtures once while authoring, and write a script that re-downloads and checks them.
- **Checks:** every mockup page loads with no console error in both themes (read `docs/design/mockups/theme.js` to see how the theme is chosen); axe-core finds zero serious or critical violations; aria snapshots are committed; static rules: no hard-coded colours outside the token definitions, every CSS custom property used is defined, every icon reference resolves, every local link and asset resolves.
- Screenshots are **not** part of this unit (they need the pinned container).
- Add an npm script to run the suite, and document it in `tests/ui/README.md`.

## Allowed edit surfaces

tests/ui/**
package.json
pnpm-workspace.yaml
pnpm-lock.yaml
.gitignore
odd/tasks/ui-tests.md

## Common rules

- **Read the issue first** with `gh issue view <N> --repo efirvida/gentle-science` (read only; never comment, edit or close it). Also read ADR-0013 (`docs/decisions/0013-desktop-workbench.md`), the decisions this unit names, and ADR-0015 for tests. The issue's acceptance criteria are the spec.
- **Test-first** for every behaviour: record the RED, then the GREEN.
- **No live model calls and no credentials.** Never read `~/.gentle-shell`, `~/.claude` or `~/.pi`.
- **Only one new dependency:** the one this task names, pinned exactly (no `^`), added with `pnpm add` in the package this task names. You may reach the npm registry for it, and for Playwright browsers if this task says so. Do not upgrade or add anything else. Commit-worthy lockfile changes may come only from that single addition.
- Follow the local style: TypeScript in `src/`, tests next to the sources, ESM, the existing `tsconfig` patterns. A new package goes into the root `tsconfig` references and the pnpm workspace the way the existing packages are.
- **Checks:**
  - `node_modules/.bin/tsc --build`;
  - `node --test` on the packages you touched;
  - `node_modules/.bin/biome check .` at the repo root, which must stay at the baseline of 4 warnings and 2 infos.
- Do not commit. Fill `## Observed` in your task file with what was built, the RED and GREEN evidence, the dependency added (with name, version and license), and what remains open, with issue items mapped to evidence. Return a summary of at most 1.5k tokens.

## Observed

Built: package `tests/ui` (Playwright, own noEmit tsconfig, owner-approved; root tsconfig not referenced), pinned fixtures, `.github/workflows/ui-tests.yml`, spec `src/mockups.spec.ts` run per mockup in light and dark.

Run (`tests/ui/ui-run.log`): 36 passed, 22 failed (1.8m). Mockups were not edited; failures are findings:
- axe serious/critical in 21 cases: `color-contrast` (14 hits), `aria-required-children` (10), `aria-allowed-attr` (8), `aria-hidden-focus` (2), `scrollable-region-focusable` (2). Affected: context-menus, ledger, library-chart, manuscript-comment, manuscript, map, notifications, reader, styleguide (light and dark), plus library and taxonomy (dark).
- static colours/tokens/CSS assets check: keyword-map (light).

Open: the mockup findings need a design decision (fix the mockups or accept them as exploratory); a CI run of the workflow has not happened.

