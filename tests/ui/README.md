# UI tests (`@kinquiria/ui-tests`)

The Playwright suite of the interface. It drives the built application in a browser against a real server
on the loopback, checks the static mockups, and compares each screen of the application with its mockup.

## Set up

```sh
pnpm install
pnpm --filter @kinquiria/ui-tests exec playwright install chromium
```

On Linux the browser needs system libraries; `playwright install --with-deps chromium` installs them where
you have the rights.

## Run

```sh
pnpm test:ui                                                                   # everything, light and dark
pnpm --filter @kinquiria/ui-tests exec playwright test src/ledger.spec.ts      # one file
pnpm --filter @kinquiria/ui-tests exec playwright test src/ledger.spec.ts --project=light
pnpm --filter @kinquiria/ui-tests exec playwright test --grep "retraction"     # by title
pnpm --filter @kinquiria/ui-tests exec playwright test src/parity.spec.ts      # the parity gate
pnpm --filter @kinquiria/ui-tests test                                         # unit tests of the helpers
```

The global set-up builds the application first. Do not build by hand while the suite runs: the tests serve
`packages/workbench-app/dist/renderer`.

Every run uses a new temporary folder as `KINQUIRIA_HOME`, so no test reads or writes your settings, keys
or libraries. Nothing calls a model or the network: the agent is a recorded script, and Python, pixi, the
LaTeX build and the providers have stand-ins in `src/`.

## What is here

| Path | What it holds |
| --- | --- |
| `playwright.config.ts` | Two projects (`light`, `dark`), viewport 1440×900, two workers, no retries, reduced motion. |
| `src/*.spec.ts` | The tests, one file per feature or journey. |
| `src/parity.spec.ts`, `src/*-parity.ts`, `src/parity-lib.ts` | The parity gate and what brings each screen to the state its mockup shows. |
| `parity-allowlist.json` | Every accepted difference between a screen and its mockup. |
| `src/mockups.spec.ts`, `aria/` | The checks of the static mockups and the stored accessible tree of each page, per theme. |
| `src/server.ts`, `src/library-app.ts`, `src/reader-app.ts`, `src/discover-app.ts` | Starting a server over a fixture project and opening the application on it. |
| `src/fake-python.ts`, `src/fake-pixi.ts`, `src/manuscript-build-fake.ts` | Stand-ins for external programs. |
| `src/electron.spec.ts`, `src/packaged.spec.ts` | The real Electron shell, and the packaged application. |
| `fixtures/` | Third-party assets the mockups load, stored by hash so the tests work offline. See `fixtures/README.md`. |

## The parity gate

`src/parity.spec.ts` opens a screen of the application and its page in `docs/design/mockups/`, in both
themes, and compares their structure: every landmark, role and accessible name of one must exist in the
other.

A difference fails the test unless `parity-allowlist.json` lists it. An entry has:

| Field | Meaning |
| --- | --- |
| `screen` | The pair being compared. |
| `item` | The role and name that differ. |
| `kind` | `missing` (in the mockup, not in the application) or `extra` (the reverse). |
| `adr` | The decision record that justifies the difference. |
| `reason` | Why, in a sentence. |

Add an entry only for a difference that a decision record accepts. Do not edit a mockup to make a test pass.

To look at both sides, set `PARITY_SHOTS` to a folder; the gate saves a screenshot of the application and of
the mockup for every pair and theme:

```sh
PARITY_SHOTS=/tmp/shots pnpm --filter @kinquiria/ui-tests exec playwright test src/parity.spec.ts --grep "parity reader"
```

## The mockup checks

`src/mockups.spec.ts` loads every HTML page of the mockups in both themes and checks: no console error, no
failed request, no accessibility violation (axe), and the accessible tree against its snapshot in `aria/`.
After an intended change to a mockup, review the difference and refresh the snapshots:

```sh
pnpm --filter @kinquiria/ui-tests exec playwright test src/mockups.spec.ts --update-snapshots
pnpm --filter @kinquiria/ui-tests fixtures:check       # the stored assets still match their hashes
```

## In continuous integration

`.github/workflows/ui-tests.yml` runs the mockup checks on every pull request. The whole suite takes long
and runs when started by hand, split in four parts. Tests tagged `@real` need a real external program and
are left out there.

## Read next

- [Testing](../../docs/guides/testing.md)
- [Adding a view or a viewer](../../docs/guides/adding-a-view-or-viewer.md)
