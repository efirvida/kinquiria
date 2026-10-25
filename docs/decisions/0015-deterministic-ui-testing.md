# ADR-0015 — Deterministic UI tests with Playwright: a scripted agent, fixed inputs, four layers

**Date:** 2026-10-25
**Status:** Proposed (architecture only; no test written)
**Implementation (2026-10-25):** Decision 2's `ScriptedDriver` exists in `packages/driver` (#185): it replays a versioned JSON agent script and fails on any unexpected prompt or dialog answer, and the same contract suite runs against the real SDK driver. Decision 6 (Playwright over the static mockups, #188) is in progress in a local worktree and not merged. No app exists yet, so decisions 1, 3–5 are not built.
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
