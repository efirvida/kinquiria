# For developers

What Kinquiria is made of and how to work on it. For what it does, see the [README](../README.md).

## Run it from source

Node 22.19 or newer and pnpm 11.

```text
pnpm install
pnpm ui                    # builds and opens the application; `pnpm ui <folder>` opens a project
pnpm typecheck
pnpm test
pnpm lint
pnpm test:ui               # the interface in a browser, in both themes
```

`pnpm --filter @kinquiria/workbench-app package:linux` makes a Linux AppImage. GitHub makes it too and drives the packaged application there, from its first screen to a printed paper, on a machine with nothing of the project installed.

Two things work without the application: the `research` command (`check`, `handoff`, `build`; [`packages/cli`](../packages/cli/README.md)) and the agent's tools as a [Pi](https://github.com/badlogic/pi-mono) package (`pi -e ./packages/harness`).

## Packages

| Package | Purpose |
| --- | --- |
| [`core`](../packages/core) | Entity, event, check, locator and capability contracts. |
| [`ledger`](../packages/ledger) | Durable, recoverable ledger: transactions, drift detection, checks, lineage and impact, handoff. |
| [`library`](../packages/library) | Bibliographic ingestion and identity, descriptors, text extraction, retrieval, reference trees, bibliometrics. |
| [`discovery`](../packages/discovery) | Query language, eight provider connectors, credentials, full-text acquisition. |
| [`writing`](../packages/writing) | Traceable manuscripts that fail closed. |
| [`compute`](../packages/compute) | Grant-bound, recoverable Runs: a fail-closed local sandbox and a simulated remote backend. |
| [`driver`](../packages/driver) | Our adapter over the Pi SDK (typed events, forwarded dialogs) and a scripted driver for deterministic tests. |
| [`harness`](../packages/harness) | The Pi package: orchestrator, postures, tools, review lenses, prompts, skill. |
| [`cli`](../packages/cli) | `research check | handoff | build`. |

## The agent, inside

You talk to one **orchestrator**, and it delegates every task that matches a posture to that posture. The postures are:

- `scout`: read-only exploration;
- `reader`: data out of papers and files, each value with its quotation;
- `analyst`: calculations, scripts and notebook cells, each change and run allowed by a person;
- `writer`: synthesis from the ledger, with no new claims;
- `reviewer`: evidence, method and calculation checks;
- `judge`: compares a panel's reviews and gives no verdict.

The orchestrator itself only converses, plans, synthesizes and queries the ledger ([ADR-0012](decisions/0012-orchestrator-postures-and-subagent-runtime.md)).

For a claim that matters, `review_panel` runs two to five blind reviewers, on different models where available. The `judge` then maps where they agree and disagree, and each review stays in the ledger as its own check. Code work goes to [gentle-pi](https://github.com/Gentleman-Programming/gentle-shell) as a separate Pi process in its own repository. A review finding stays `addressed` until a different reviewer passes a later revision (`ledger_findings`).

The package loads **its capabilities as tools, but declares only two to the model** (`capability_search` and `capability_describe`), plus the delegation tools. A capability's tool appears when the model describes that capability, so the model's context stays small. Anything that changes the scientific record (promoting a claim, retracting a source, joining keywords into a concept, accepting a candidate, recording checks) asks a person first: the agent can ask, it cannot decide. Provider keys are typed by a person into a dialog or set in the environment, never passed through the model.

In Pi the prompts are `/lit-review`, `/audit-claim` and `/draft`. Delegated work and panels run inside the desktop application, with the models chosen in its Settings. In Pi alone the package loads, and the agent does the work itself:

```text
pi -e ./packages/harness
/lit-review "adaptive mesh refinement for elliptic problems" ./library
```

## Lineage, not a truth badge

A `Claim` links through an `EvidenceLink` to a versioned source or asset and a locator. Runs connect inputs and executed analysis to artifacts. The queries are **lineage** (what supports this?) and **impact** (what depends on a changed input?). Removing support invalidates dependent checks or calls for reassessment; it does **not** automatically make a claim false.

| Check dimension | What a scoped result can establish | What it cannot establish |
| --- | --- | --- |
| Locator validity | A particular locator resolves against a particular asset version | That the passage entails the claim |
| Semantic support | A recorded assessment of a claim–evidence relation | Universal truth or absence of counterevidence |
| Execution reproduction | An executed comparison meets a declared tolerance | That the method is scientifically appropriate |
| Methodological assessment | A review under a declared domain profile | A general guarantee of scientific validity |

Each check records its subject/input revisions, procedure, reviewer or tool, limitations and result: `pass`, `fail`, `inconclusive` or `not_run`. There is **no global scientific `verified` state**. Different agent identities or model families do not guarantee independent judgment; reviewer context/exposure and possible shared errors must be recorded.

Temporary session work becomes a durable research record only through explicit promotion. Pi is the first host, but records must remain interpretable without its sessions. Records are readable entity files plus append-only events and a rebuildable index, with an explicit recovery protocol; durability is tested on one machine and one local filesystem, and a second writer is refused rather than coordinated.

## What was run against the real world, and what was not

Experimental prototype, unreleased (all packages `0.0.0`; APIs may change). 1,300+ tests pass on Node 22 and 24. The search and reading of papers was run against real services (five free databases, Scopus, Crossref, ORCID, arXiv, Elsevier open access) and, with a real model, the lazy tools, the verifier, the scout, the skill and the refusal to write without a person; the records of those runs are in [`odd/tasks/`](../odd/tasks) (`live-run.md`, `first-model-runs.md`).

**The orchestrator** was run once with real models (NaN, in a container that the repository no longer has; [`experiments/orchestrator-e2e/`](../experiments/orchestrator-e2e/README.md)):

- **Passed:** Pi loading the package and its six agents, gentle-pi as a separate process, and refusing to record checks without a person.
- **Failed:** delegation, the blind panel and the thinking audit. Children returned reports that did not conform, and the run went over its token budget.

A rerun after the conformance fix stayed within its budget (93k of 150k tokens, [`experiments/orchestrator-e2e/rerun/`](../experiments/orchestrator-e2e/rerun/README.md)):

- **Passed:** delegation to the scout on the first try; two blind verifiers with valid reports; recording their checks in the ledger and reading the findings back.
- **Failed:** the judge and the thinking audit. After the fixes, a final run ([`experiments/orchestrator-e2e/final/`](../experiments/orchestrator-e2e/final/README.md)) passed both: the judge completed a validated map of the panel, and a worker's raised thinking level was recorded.

Not yet shown to work: IEEE Xplore, Web of Science and SpringerNature open access (implemented from documentation, no key to test with); CORE and Elsevier's PDF route, ROR and ORCID-alias lookups (tested with documented responses only); importing an export into VOSviewer; the Pi driver and the code session's grounding pack in a live session; a person answering the confirmation dialogs in Pi; a human reuse test of a record (#58) and human review of the writing (#60). Relevance is decided by a person: there is no source classifier yet. The design stance, the milestones M0–M6 and what each did and did not show are in [`docs/background.md`](background.md); the detailed design is [ARCHITECTURE.md](../ARCHITECTURE.md) and the decisions are in [`docs/decisions/`](decisions/README.md).

## Where the reasons are

- [Decision records](decisions/README.md): each important choice, what was rejected and why.
- [ARCHITECTURE.md](../ARCHITECTURE.md): the original proposal, in Spanish. The decision records prevail where they differ.
- [Background](background.md): the design stance and the first milestones.
- [`experiments/`](../experiments): trials with their results, failures included.
- [`odd/tasks/`](../odd/tasks): the work log.
