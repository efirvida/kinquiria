# Testing

There are three kinds of automatic test. None of them calls a model or reaches the network.

| Kind | Where | Runner | Command |
| --- | --- | --- | --- |
| Unit tests of a package | `packages/<name>/src/*.test.ts` (`workbench-app`: `test/*.test.ts`; `harness` also `extensions/*.test.mjs`) | `node:test` | `pnpm test`, or `pnpm --filter @kinquiria/<name> test` |
| The application in a browser | `tests/ui/src/*.spec.ts` | Playwright, Chromium | `pnpm test:ui`, or one spec (below) |
| The mockups themselves | `tests/ui/src/mockups.spec.ts` | Playwright | `pnpm --filter @kinquiria/ui-tests exec playwright test src/mockups.spec.ts` |
| How fast it is over a large project | `tests/performance/measure.ts` | the desktop application | `node tests/performance/measure.ts`, after `pnpm build`, with nothing else running. It prints numbers to compare with an earlier run on the same computer, and nothing fails |

CI (`.github/workflows/`) runs type check, unit tests and lint on Node 22 and 24, and the mockup checks, on
every pull request. The whole application suite takes hours and is started by hand from the Actions page. A
third workflow builds the Linux AppImage and drives the packaged application. Two are run by hand: `other-systems.yml`
(the package tests on Windows and macOS) and `other-packages.yml` (the application built and driven on both, unsigned).

## Unit tests

They use Node's built-in runner and `node:assert/strict`. A package's `test` script compiles it and runs the
compiled tests from `dist/`; `workbench-app` runs its TypeScript tests directly.

```sh
pnpm --filter @kinquiria/library test
pnpm --filter @kinquiria/library typecheck && node --test packages/library/dist/bibtex.test.js   # one file
```

What a good test here looks like:

- **It works on real files in a temporary folder**, not on mocks of the file system. The server has
  `createFixtureProject` (`packages/workbench-server/src/fixture.ts`) for a whole project.
- **It tests a property, not only an example.** For the ledger: the result does not depend on the order of
  independent writes, and rebuilding the index twice gives the same bytes.
- **Anything that checks something is shown to fail.** A test of a check includes the input that must make
  it fail.
- **The network is injected.** Code that calls a provider takes an `HttpClient`; tests pass `recordedHttp`
  with recorded responses (`packages/discovery/src/http.ts`).
- **The clock is injected** where time matters (`now` options).

Some tests need a program of the computer (Python, Poppler, bubblewrap, a real Tectonic). They are skipped,
with the reason, when it is absent.

## The application in a browser

`tests/ui` builds the application once (`src/global-setup.ts`), then each test starts a real server over a
fresh temporary project and serves the built renderer on a loopback address (the server's HTTP transport).
Playwright drives it in headless Chromium.

```sh
pnpm --filter @kinquiria/ui-tests exec playwright install chromium          # once
pnpm --filter @kinquiria/ui-tests exec playwright test src/ledger.spec.ts
pnpm --filter @kinquiria/ui-tests exec playwright test src/ledger.spec.ts --project dark
pnpm --filter @kinquiria/ui-tests exec playwright test -g "a project with no claims"
```

Every spec runs twice, as the projects `light` and `dark` of `tests/ui/playwright.config.ts`. The viewport
is 1440×900, reduced motion is requested, there are no retries and no screenshots.

What keeps the runs the same every time:

- **No model.** The agent replays a recorded script through `ScriptedDriver`: `test.use({ agent: script })`.
  Without a script the agent is unavailable, which is itself a state to test.
- **No network.** `guardNetwork` (`src/network.ts`) aborts every request that is not to the test's own
  server, and the test fails if one was attempted.
- **No programs of your computer.** The notebook kernel, pixi, Tectonic and the grammar checker have
  stand-ins (`fake-python.ts`, `fake-pixi.ts`, `manuscript-build-fake.ts`). Tests tagged `@real` use the real
  ones and are left out of the usual run with `--grep-invert "@real"`.
- **No settings of yours.** The configuration sets `KINQUIRIA_HOME` to a new temporary folder, so no test
  reads or writes your settings, keys or libraries.

A spec starts like this (`src/ledger.spec.ts`):

```ts
import { openApp, test, watch } from "./library-app.ts";

test("a project with no claims begins with one", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/ledger");
  await expect(page.getByRole("heading", { name: "No claims yet" })).toBeVisible();
  // ...
});
```

- `app` is the fixture of `src/library-app.ts`: the server, its project folder and `app.call(method, params)`
  to seed data through the real protocol.
- Find elements by role and accessible name, as a person using a screen reader would. This also keeps the
  interface accessible.
- Most specs also run axe and accept no serious or critical violation.

Practical points:

- Do not rebuild the application while a run is in progress: the specs serve `dist/`.
- The suite runs two workers. A machine under load makes timing-sensitive tests fail; run fewer specs
  rather than raising timeouts.
- Results go to `tests/ui/test-results/` (ignored by git).

## The parity gate

`tests/ui/src/parity.spec.ts` compares each screen of the application with its mockup. For every pair it
loads both, builds an inventory from the accessibility tree and the DOM (landmarks, named regions, lists,
tables and trees, column headers, controls with their states, headings, icons, and their order), and
reports each item that is `missing` (in the mockup, not in the application) or `extra` (the reverse).

```sh
pnpm --filter @kinquiria/ui-tests exec playwright test src/parity.spec.ts
pnpm --filter @kinquiria/ui-tests exec playwright test src/parity.spec.ts -g "parity library$"
```

A run writes `tests/ui/test-results/parity-report.md` and `.json` with every difference.

**The allowlist.** `tests/ui/parity-allowlist.json` is an array of accepted differences:

```json
{
  "screen": "library",
  "item": "separator \"Side panel width. Arrows resize, Enter hides or shows.\" in page {} icons=[]",
  "kind": "extra",
  "adr": "docs/design/identity.md#workbench-layout",
  "reason": "Owner-approved splitter: Workbench layout specifies Side panel (resizable, 240–320 px)."
}
```

- `item` is the exact text the gate reports.
- `adr` must name an existing heading or numbered decision of a record in `docs/decisions/`, or of
  `docs/design/identity.md`. The gate checks that the file and the anchor exist.
- A malformed, duplicated or **stale** entry (one that matches no current difference) fails the gate.

The allowlist is not a way to make the gate pass. An entry needs a decision that allows that difference;
"not built yet" is a reason only for an element that is left out under ADR-0075, never for one that is
drawn differently.

The gate checks structure. It does not look at pixels: compare the screen with the mockup by eye, in both
themes, before you call a change of the interface done.

## The mockups

`src/mockups.spec.ts` checks every HTML page of `docs/design/mockups/` in both themes: no console error, no
failed request, axe, the accessible tree against a stored snapshot (`tests/ui/aria/`), no literal colour
outside `tokens.css`, every icon and link resolves. Third-party scripts and fonts the mockups load are stored
by hash in `tests/ui/fixtures/` and served locally.

## Runs against real services

`tests/live/` holds scripts that drive the application with real providers and a real model. They are not
part of any test command: they need a network, your own keys and they cost money. They are for reproducing
by hand what a person would see.
