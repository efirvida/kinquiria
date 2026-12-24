# ADR-0015 — Deterministic UI tests with Playwright: a scripted agent, fixed inputs, four layers

**Date:** 2026-10-25
**Status:** Accepted, partly implemented (2026-12-10, acceptance review; the acceptance spike is not run as written). History: Proposed (the app specs run; the acceptance spike below has not been run as written)
**Implementation (2026-12-10):** built: Electron specs (`tests/ui/src/electron.spec.ts`), the packaged app (`packaged.spec.ts`), `ScriptedDriver` (`packages/driver/src/drivers.ts`), contract specs, axe, aria snapshots, the network guard (`tests/ui/src/network.ts`) and the structural parity gate. Not built: component tests, and screenshot comparison (no `toHaveScreenshot`). The counts of 2026-10-26 are history; the last full run is in `odd/tasks/v1-close.md`.
**Implementation (2026-10-26):** the app exists, so decisions 1–6 are partly built, all in `tests/ui` and offline.
- **Decision 1, Playwright only.** Built for the app specs and the mockup suite. Logic below the UI stays on `node:test`. Not built: component tests, and end-to-end tests of a packaged app. The Electron specs launch the unpackaged build with `_electron.launch()`, in the light theme only.
- **Decision 2, scripted agent.** Built. `ScriptedDriver` (`packages/driver`, #185) replays a versioned JSON agent script and fails on any unexpected prompt or dialog answer. The server runs it through `--agent-script` (`WORKBENCH_AGENT_SCRIPT` in Electron). Specs use `packages/workbench-server/src/fixtures/agent-demo.json`, and their own scripts for stop and wrong-answer cases. A wrong answer shows the script's message in the session. Not built: recording a script from a real run, and a contract test of the scripted driver against real Pi in a tagged suite.
- **Decision 3, fixed inputs.** Partly built.
  - *Network:* the context blocks every request outside the loopback origin (`tests/ui/src/network.ts`), the server gets a refusing HTTP client, and the offline search is asserted to send nothing. No recorded provider responses exist yet.
  - *Data:* a deterministic fixture project (`createFixtureProject`) with two named libraries, a folder of PDFs, a map, a notebook and proposals. Tests start servers with an empty environment and their own credentials file.
  - *Rendering:* fixed 1440×900 viewport, reduced motion, both themes.
  - *Toolchains:* the server has no build or kernel, and tests assert that nothing is spawned.
  - Not built: Playwright's clock and an injected clock for time, fixed layout seeds, the large fixture variant, bundled fonts (IBM Plex is not bundled), and the tagged suite with real toolchains.
- **Decision 4, four layers.**
  - *Contract tests:* built. Each view has a `*.contract.spec.ts` that checks every `/rpc` response and server event of its journey against the schema, and `contract.test.ts` in the server does so for every method.
  - *End-to-end:* partly. The app specs run the built renderer over the loopback HTTP+SSE transport, plus one Electron launch per view. The journeys covered are the Library, Files, Agent, Discover, Manuscript and Map ones, not the packaged app.
  - *Aria and axe:* built, in both themes. Aria snapshots live in `tests/ui/aria/{light,dark}`, and axe must find no serious or critical violation.
  - *Static rules:* built. No hard-coded colours, every token defined, links and assets resolve. xyflow's vendor stylesheet is checked differently: it must be byte for byte the shipped file, and our CSS must set every `--xy-*` variable it reads.
  - Not built: screenshots (`toHaveScreenshot`), and the pinned Linux container for pixels.
- **Decision 5, assertions on the record's rules.** Partly built. Tested: an agent proposal changes nothing until a person confirms, a stale proposal can only be rejected, a conflict keeps the person's text, no internal agent name appears anywhere, and offline search sends nothing. Not built: key-secrecy checks (no settings exist) and notifications.
- **Decision 6, mockups.** Built: `mockups.spec.ts` runs over `docs/design/mockups/` with local CodeMirror, ECharts and font fixtures. At the Map view commit, 22 of its runs failed on axe and CSS findings inside old mockup HTML. They are failures, not skips, and no app file causes them.
- **Count at the Map view commit:** 261 passed, 5 skipped (the Electron launches in the dark theme), 22 failed (the mockup runs above).
**Supersedes:** —
**Related:** [ADR-0013](0013-desktop-workbench.md) decisions 1–4, 14–16; [ADR-0014](0014-agent-access-to-workspace-knowledge.md); [ADR-0012](0012-orchestrator-postures-and-subagent-runtime.md); [ADR-0008](0008-external-discovery-connector.md) (injectable HTTP); [visual identity](../design/identity.md)

## Context

The workbench is an Electron app whose main feature, the agent, is non-deterministic. A UI test that calls a real model can pass and fail on the same code, costs money and needs credentials. The owner wants UI tests that are deterministic and never call an LLM.

The forces:

- **One seam already isolates the agent.** All Pi access goes through our `pi-driver` (ADR-0013 decision 2), and the workspace tools through the server (ADR-0014). Whatever stands behind the driver, the UI sees the same events, dialogs and proposals.
- **The other sources of variation are known:** network (discovery connectors, tiles, CDNs), time, randomness (layout seeds, ids), fonts and rendering per platform, animations, the user's environment (toolchains, sandbox), and the size of real data.
- **The tool must drive Electron itself.** Playwright launches and controls Electron apps through `_electron.launch()`: the main process, its windows and their pages. This support is marked **experimental** (Playwright docs, class `Electron`). It also offers a clock API, accessible-tree snapshots (`toMatchAriaSnapshot`) and screenshot comparison (`toHaveScreenshot`). Cypress is not a fit:
  - its docs say testing an Electron app "will not just work";
  - its Electron alpha was discontinued;
  - Cypress 16 deprecates its bundled Electron browser.

## Decision

1. **Playwright is the only UI test runner.** It runs unit-free browser tests, component tests and end-to-end tests of the packaged Electron app. Logic below the UI keeps the repository's existing `node:test` suites.
2. **No test calls a model.** A `ScriptedDriver` implements the `pi-driver` interface and replays a recorded **agent script**: a versioned JSON file of the events a session emits (turns, streamed text, tool calls and results, subagent start and end, dialogs, proposals), with the dialog answers it expects.
   - A script can be recorded once from a real run, with secrets and personal paths removed, or written by hand.
   - The scripted driver fails the test if the UI sends an answer or a prompt the script does not expect, so a test also checks what the UI sends.
3. **Every other source of variation is fixed:**
   - **Network:** the discovery connectors' injectable HTTP (ADR-0008) serves recorded responses, and the test app has no network grant. Any request not served by a fixture fails the test.
   - **Time:** Playwright's clock in the renderer, and an injected clock in the server.
   - **Randomness:** fixed seeds for layouts and clustering, and deterministic ids in test mode.
   - **Data:** a seeded fixture project with a library, ledger, notes, maps, a manuscript and runs. It is small enough to read and large enough to scroll, with one large variant for performance budgets.
   - **Rendering:**
     - fonts are bundled;
     - animations are off (`prefers-reduced-motion`, and the `animations: "disabled"` screenshot option);
     - a fixed viewport, 1440×900 for desktop shots;
     - both themes;
     - screenshots are taken only in the pinned Linux container, so pixels compare against one platform.
   - **Toolchains and sandbox:** fakes behind the same server interfaces (a build that returns a fixture PDF and log, a kernel that returns fixture outputs, a sandbox that reports a chosen state). One separate, tagged suite runs the real ones in CI images that have them.
4. **Four layers, cheapest first:**
   - **Component tests** of each React view and signature component (claim chip, proposal card, comment card, context menu, notification) in every state from the identity guide, in both themes.
   - **Contract tests** of the message layer between renderer and server: every message type validates against its schema, in both directions.
   - **End-to-end tests** of the packaged app with the scripted driver, one per user journey. The journeys come from the mockups' index: start an empty project and ask the agent; discover and import with the agent; read a PDF and save an anchored note; comment on and accept a proposal in the manuscript; build and sync the PDF; run a notebook cell and keep the output; promote a draft claim with a person's confirmation; receive and act on notifications; change settings and keys.
   - **Visual and accessibility checks:**
     - screenshot comparison of each mockup-equivalent screen;
     - aria snapshots of each screen's accessible tree;
     - an axe-core scan with zero serious violations;
     - the static rules the mockups already follow: no hard-coded colours, every token defined, every icon reference resolved.
5. **Assertions follow the record's rules, not only the pixels.** Tests assert the behaviour the ADRs promise. For example:
   - an agent write appears as a proposal and changes nothing until accepted;
   - a stale proposal is shown stale;
   - a change to the record opens a person's confirmation;
   - a key typed into settings never appears in the driver's received messages or in any log;
   - a "needs you" notification cannot be dismissed;
   - a chart export carries its denominator.
6. **The mockups are tested now.** Until the app exists, the same Playwright setup runs over `docs/design/mockups/`: static rules, aria snapshots, axe, both themes, and link integrity. The mockups that load libraries from a CDN (CodeMirror, ECharts) are run with those modules served from a pinned local fixture, never from the network.

## Options considered

### Cypress

- **Pros:** a good interactive runner and debugging experience for web apps.
- **Cons:** it cannot drive an Electron app's main process or windows, its Electron support was discontinued, and its bundled Electron browser is being deprecated.
- **Rejected because:** the app under test is Electron.

### WebdriverIO with its Electron service

- **Pros:** dedicated Electron support, not marked experimental.
- **Cons:** a second ecosystem for component and visual testing, and the team would need two runners.
- **Not chosen:** Playwright covers all four layers with one runner. WebdriverIO is the fallback if Playwright's experimental Electron support blocks a needed case.

### Tests against a real model with tolerant assertions

- **Rejected because:** they are non-deterministic, cost money, need credentials, and their failures are not reproducible. Agent quality is measured by the separate evaluation and spike work (ADR-0003, ADR-0012), not by UI tests.

### Mocking at the network level (HTTP to the model provider)

- **Pros:** exercises Pi itself.
- **Cons:** tests would depend on Pi's internals and on provider wire formats that change, and they still would not make tool calls deterministic.
- **Rejected because:** the driver seam is ours and stable. Pi's own behaviour is covered by the `pi-driver` contract tests against a real Pi in a separate, tagged suite.

## Consequences

### Positive

- UI tests are reproducible, free and runnable offline and without credentials.
- Recorded agent scripts double as documentation of what each journey looks like.
- The promises that protect the record are asserted mechanically.
- The mockups gain a regression net before any app code exists.

### Negative

- Playwright's Electron support is experimental, so an Electron or Playwright upgrade can break the end-to-end layer.
- Agent scripts drift from what real sessions emit when Pi or our tools change. They need re-recording, and a contract test against real Pi to notice the drift.
- Screenshot baselines are tied to one Linux image. Platform-specific rendering on macOS and Windows is checked only by functional tests, not by pixels.
- Fakes for builds, kernels and the sandbox can hide integration failures. The tagged suite with real toolchains must actually run in CI, or those failures surface late.
- A seeded fixture project is one more artifact to keep consistent with the ledger and library schemas as they evolve.

### Neutral

- The scripted driver is also useful for demos and for screenshots in documentation.

## Acceptance spike (to run before this becomes Accepted)

1. `_electron.launch()` starts a minimal app built from the workbench skeleton. A test reads the window's accessible tree and takes a screenshot in the pinned container. The screenshot is identical across three runs.
2. A `ScriptedDriver` replays a script with a streamed turn, one tool call, one dialog and one proposal. The test answers the dialog, accepts the proposal and asserts the file change. A deliberately wrong answer fails the test with a message naming the expected step.
3. The test app makes no network request outside fixtures: an unexpected request fails the run.
4. A key typed in settings is absent from every message the scripted driver received and from all logs.
5. The mockup suite runs over `docs/design/mockups/` in both themes, with zero serious axe violations, all links resolving and no hard-coded colours.

## Compliance

- Complies with ADR-0013, whose driver seam and proposals it relies on, and with ADR-0014, whose recorded reads it asserts.
- Complies with ADR-0008: the connectors' injectable HTTP is what makes discovery testable.
- Complies with P11: Playwright and axe-core are dependencies, not forks.
- Leaves model-quality evaluation to the existing spike and evaluation records.

## Amendment: acceptance review (2026-12-10)

**Accepted.**

**Changes to the decision:**
1. Decision 4's screenshot layer is not an automatic gate. The gate is the structural parity test, and the look is compared by a person from side-by-side screenshots in both themes (the project rules). If a pixel gate is added later it starts with screens that have no editor and no canvas.
2. Component tests are dropped from decision 1 until a case needs one; the views are tested through the app.
3. A small suite tagged as real (a real compiler, a real kernel, the packaged app) runs before a release, because fakes cannot show an integration failure. Parts of it exist; the record lists them when the suite is named.
4. Spike step 4 (a key never reaches a trace or a screenshot) becomes a test.

Accepted here means the design intent is accepted (README of this folder). By the owner's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.

## The suite tagged as real (2026-12-10)

Item 3 of the acceptance amendment, made concrete. A test is tagged `@real` (Playwright's `{ tag: "@real" }` option, a title or a `test.describe`; Playwright 1.64) when what it asserts depends on something a fake cannot show: the real Electron app, the packaged binary, or a TeX program on the machine. The tag changes nothing a test asserts.

Run only these, before a release, in both themes:

```sh
pnpm --filter @kinquiria/ui-tests exec playwright test --grep @real
```

`pnpm --filter @kinquiria/ui-tests exec playwright test --list --grep @real` lists them without running. 31 tests per theme (the Electron and packaged ones run in the light project only; the dark one skips them).

| Kind | Specs |
|---|---|
| Real Electron (headless) | `electron.spec.ts` (3), `electron-startup.spec.ts` (3), `project-folder.spec.ts` (1), `project-migration.spec.ts` (2), `start.spec.ts` (1), `welcome-ready.spec.ts` (2), `unsaved-guard.spec.ts` (6), `files-close-unsaved.spec.ts` (1), `manuscript.spec.ts` (1), `map.spec.ts` (1) |
| The packaged app | `packaged.spec.ts` (1; skipped unless the binary exists, see the file for `KINQUIRIA_PACKAGED`) |
| A real TeX program (skipped where `pdflatex` or `bibtex` is not installed) | `manuscript-build.spec.ts` (3), `manuscript-references.spec.ts` (1), `settings-latex.spec.ts` (5) |
| A real notebook kernel (skipped where the Python named by `KINQUIRIA_PYTHON`, or `python3`, has no ipykernel) | `notebook-real.spec.ts` (7, since 2026-12-24): run and variables, an error and its line, interrupt and restart, a kept figure (needs matplotlib), a table and an HTML page (needs pandas), a long output, a script in Analysis. Every other notebook spec runs on a stand-in. No spec runs a real R or Julia kernel or a real JupyterLab. |

Item 4 is built: `tests/ui/src/secrets.spec.ts` gives a recognisable fake model key and source key the way the app takes them, runs a scripted agent turn and a discovery search, and asserts that neither key is in the Playwright trace, the aria snapshots, the page text and markup, the console, the network bodies and requests the page saw, the server's answers, or any file the app kept outside the credentials store. A control test shows the checker finds a key planted in a file.
