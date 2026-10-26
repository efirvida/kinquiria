# Check the static mockups offline

Run `pnpm test:ui` from the repository root. It checks all 28 HTML mockups in
light and dark themes, with real locally captured CodeMirror, ECharts and IBM
Plex fonts. No mockup files are modified. Existing accessibility defects remain
failures, not skips or accepted baselines; see [`## Observed`](../../odd/tasks/ui-tests.md#observed).

## Quick path

```sh
pnpm install --frozen-lockfile
pnpm --filter @gentle-science/ui-tests exec playwright install chromium
pnpm --filter @gentle-science/ui-tests typecheck
pnpm --filter @gentle-science/ui-tests test
pnpm test:ui
```

Dependency/browser installation needs network. The tests themselves do not.
On Linux without browser system libraries, use the CI container below (or ask
your administrator to install Playwright's system requirements).
Node 22.19+ is required; Node 24 is used in CI. This package has a separate
`noEmit` TypeScript configuration and intentionally is not a root build reference.

## The app specs

Besides the mockups, two specs test the workbench app itself. A global setup
builds `packages/workbench-app` once, with tsc and Vite, before any spec runs.

- **`src/app.spec.ts`:** headless Chromium against the Vite build, served by the
  `workbench-server` loopback HTTP transport. It runs in both themes and checks the
  aria snapshot, axe, and the static colour and token rules. It also checks that
  no visible text carries the product name.
- **`src/electron.spec.ts`:** launches the real Electron app, in the light
  project only. It checks the preload → MessagePort → utility-process round trip
  and that the renderer has no Node API. On Linux it passes
  `--ozone-platform=headless`, so no window or display is needed.

Electron 45 has no install script, so fetch its binary once after
`pnpm install`:

```sh
pnpm --filter @gentle-science/workbench-app setup:electron
```

## What a run checks

| Check | Enforcement |
| --- | --- |
| Every page, both themes | Automatically discover every `mockups/*.html`; use `?theme=light` / `?theme=dark` as `theme.js` specifies. |
| Runtime errors | Fail console errors, uncaught errors, failed requests and HTTP errors. Require the real CodeMirror editor to mount. |
| Accessibility | Run axe without disabling rules; reject every serious or critical violation. Attach full results to the JSON report. |
| Accessible tree | Compare `aria/{light,dark}/*.aria.yml`; theme-specific, reviewable baselines, not screenshots. |
| Colours and tokens | Inspect linked/imported CSS and inline styles; reject literal hex, functional and named colours outside custom-property definitions, including literal fallbacks. Check every `var()` reference against loaded definitions and script `setProperty()` declarations. Token-based `color-mix()` is allowed. |
| Icons and links | Resolve runtime SVG `<use>` fragments against page ids. Check local HTML links and asset URLs over HTTP; check CSS `url()` assets too. Cross-page fragments can be JavaScript router states, so target files, not fragment ids, are checked. External navigation links are not followed. |
| No outside requests | Before navigation, intercept context requests and abort any non-server origin. Reject WebSockets and disable service workers. A probe test proves an unexpected remote fetch is blocked. |
| Fixture integrity | Verify every stored SHA-256 before the server listens. Rewrite URLs only in memory; keep upstream bytes on disk. |

The dependency-free Node HTTP server binds an ephemeral port on **127.0.0.1** and
serves only `docs/design/` (including tokens and the identity document linked by
the index) plus the fixture manifest's exact assets. It rejects path traversal.
Each worker closes its server at teardown. Viewport is 1440×900, reduced motion
is requested, and renderer time and randomness are fixed. Each test gets a fresh
browser context with no stored theme. Screenshots and traces are disabled.

## Review and refresh

```sh
# Verify local hashes without network:
pnpm --filter @gentle-science/ui-tests fixtures:check
# Re-download exactly the recorded URLs, rejecting any digest mismatch:
pnpm --filter @gentle-science/ui-tests fixtures:download
# Intentionally refresh accessible trees after reviewing a design change:
pnpm --filter @gentle-science/ui-tests exec playwright test --update-snapshots
# Focus on one page in one theme:
pnpm --filter @gentle-science/ui-tests exec playwright test --grep manuscript.html --project light
```

Refresh does **not** waive axe/static/runtime failures. Initial fixture capture
(`node tests/ui/src/fixtures.ts --capture`) is an explicit authoring operation:
it follows the CDN module graph and font CSS, writes a new manifest, and must be
reviewed. Ranged transitive CDN URLs are frozen by their recorded bytes and digest;
re-download rejects upstream resolution changes. See [fixture provenance](fixtures/README.md).

Generated JSON reports and failure context are ignored under `tests/ui/test-results/`.
No credentials, model calls or application backend are involved.

## Structural mockup parity gate

```sh
cd tests/ui
npx playwright test src/parity.spec.ts
# One screen, still in both themes:
npx playwright test src/parity.spec.ts -g "parity library$"
```

`src/parity.spec.ts` owns the screen-to-mockup map and reuses the offline mockup
server and fresh workbench fixture. Built screens fail normally on missing **or
invented** chrome; unbuilt screens appear as `not-built` in the report. No expected
failures, snapshots or demo-record baselines waive drift. The detector mutation
test adds/removes buttons only in disposable browser DOMs, never in source files.

Chromium's accessibility tree supplies roles, names, heading levels and control
states. DOM metadata adds SVG symbol ids (inline SVGs are matched by geometry).
The inventory retains landmarks, named sections, list/table/tree containers,
column headers, controls, headings and region-relative order. Record rows/items
and their nested controls are excluded, not entire tables or lists. Product name
comes from `product.ts`; project names, whitespace and digits are normalized.
Only the mapped initial/open fixture state is compared; hidden popovers and
alternate states need additional mapped pairs before this gate can cover them.
This is a structural gate, not proof of visual fidelity: AGENTS.md still requires
screenshot review in both themes for UI changes.

`test-results/parity-report.json` and `parity-report.md` contain per-screen/theme
counts and a table of every missing/extra item. Each screen also has a separate
`unavailable (honest)` section with its count, controls and reason text (JSON:
`unavailable` count and `honestUnavailable` entries). Full inventories are attached
to each test.

Following AGENTS.md rule 1, an enabled mockup control may be honestly unavailable
in the app without failing parity. It must match the role, accessible name,
region, icons and every other state exactly; only disabled/aria-disabled may
differ. The app must be disabled or `aria-disabled="true"`, with a `title` or
accessible description containing “not yet available” or “not available”
(case-insensitive). Native disabled controls, `aria-describedby` and
`aria-description` are supported. Unexplained disabling, renaming, changed icons
or any other state difference still fails as missing/extra. Honest unavailable
controls still participate in ordering checks. This is comparator behavior, not
an allowlist waiver, and the report keeps each accepted control visible for review. A `-g` run reports only executed pairs plus the unbuilt inventory.
Failures are intentional today: fix the app against the mockup, not the gate.

`parity-allowlist.json` contains only owner-approved side/dock splitter exceptions,
justified by the resizable-panel text in `identity.md#workbench-layout`. The owner
requires CORE_API_KEY to be absent from Settings sources. The mockup has no CORE
row: if a draft exposes that control, the gate reports it as extra, not allowed.
An allowance has `screen`, exact reported
`item`, `kind` (`missing` or `extra`), `adr` and `reason`. The ADR must already
explicitly justify that difference; a statement that functionality is unbuilt is
not permission to omit it. References must name an existing
`docs/decisions/NNNN-name.md#heading-slug`, a `#decision-N` numbered decision,
or the owner-approved `docs/design/identity.md#heading-slug`.
The gate rejects malformed, duplicate, unknown-screen and stale entries, missing
ADR files and nonexistent headings/decisions. Human review must still verify
that the cited text actually authorizes the particular difference.

## CI

[`.github/workflows/ui-tests.yml`](../../.github/workflows/ui-tests.yml) installs
locked workspace dependencies and Chromium, type-checks/tests the setup, then runs
the suite in `mcr.microsoft.com/playwright:v1.61.1-noble` on Linux. That image version
matches the exact `@playwright/test` version. The workflow is authored here; a hosted
CI execution is separate evidence. No screenshot baselines are part of this unit.

Direct additions are only `@playwright/test` **1.61.1** (Apache-2.0) and
`@axe-core/playwright` **4.11.1** (MPL-2.0). No other package versions were changed.
