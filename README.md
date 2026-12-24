# Kinquiria

**Find the literature, keep it as records you can audit, and tie every scientific claim to the exact passage that supports it.** A research harness for [Pi](https://github.com/badlogic/pi-mono), built around a portable ledger instead of a chat history.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Status: experimental prototype](https://img.shields.io/badge/status-experimental%20prototype-orange)](#status-and-limits)
[![CI](https://github.com/efirvida/kinquiria/actions/workflows/ci.yml/badge.svg)](https://github.com/efirvida/kinquiria/actions/workflows/ci.yml)

## What it does

| | |
| --- | --- |
| **Search many databases at once** | One boolean query, `"adaptive mesh refinement" AND (elliptic OR Poisson)`, goes to OpenAlex, Crossref, arXiv, Semantic Scholar, PubMed and Scopus (IEEE Xplore and Web of Science are implemented too). Each provider says whether it answered, failed, was rate limited or could not express the query. Nothing is approximated silently. |
| **Build a clean library** | Results from every provider go through one path that resolves identity: the same paper from five databases becomes one source (24 records became 19 in a live run), a title never merges two works, and two people are never merged by name. What each provider says (open access, PDF address, citations, fields, funders) is kept as a dated claim, and where providers disagree the disagreement is shown. |
| **Follow the references** | The references a paper cites become ranked candidates for further reading, ordered by how many library sources cite them. A person decides which become sources. When a publisher deposited no references, a local GROBID reads them from the stored PDF (the PDF never leaves your machine); without DOIs they are kept as text, not lost. |
| **Get the full text, lawfully** | Open-access PDFs, JATS and structured XML from arXiv, Unpaywall, Europe PMC and Elsevier (with your key). Files are accepted by what their bytes are, never by what a server claims, and stored by content hash. |
| **Download in bulk** | A plan (no network) shows which sources can be fetched and why; a run fetches them under one request budget, skips what already has text, does not retry a recent failure, remembers every attempt, and resumes where the budget stopped. |
| **Search inside what you hold** | Passages are found in the stored texts with an exact address (page and character range). "No evidence" is a valid answer; it is never replaced by a guess. |
| **Tie claims to evidence** | A claim links to a versioned source and an exact locator. Checks are scoped (locator validity, semantic support, reproduction, methodology), bound to a version, and never collapse into a single "verified". Retract a source and see what depends on it. |
| **Write without losing the thread** | Manuscripts are built from the ledger and fail closed: a figure, table or number that cannot be traced stays visible and is reported. |
| **Read a PDF's structure** | With a local GROBID, a stored PDF becomes sections, paragraphs, figures, tables and formulas, each with the pages it lies on, so evidence can point at a page. The PDF never leaves the machine. |
| **Organise by subject** | Versioned theme taxonomies that always offer `none`, `other` and `unclear`; a queue of proposed keyword equivalences; concept bindings that can be undone. A person approves each change. |
| **Curate authors and institutions** | A person decides whether two author records are one person (reversibly), maps free-text affiliations to ROR, and adds ORCID name variants as documented aliases. |
| **Study the library** | Bibliometric tables by year, author, keyword, institution and country, and networks (co-authorship, keyword co-occurrence, citation, co-citation, coupling) with full or fractional counting, exportable to VOSviewer. Each reports how many records it could not count. |
| **Run analyses safely** | The agent can run a command as a recorded `Run` (code, inputs, outputs, environment digest), inside a sandbox with explicit file and network grants, each approved by a person. Without the sandbox, nothing runs. |

## How it works with an agent

You talk to one **orchestrator**, and it delegates every task that matches a posture to that posture. The postures are:

- `scout`: read-only exploration;
- `reader`: data out of papers and files, each value with its quotation;
- `analyst`: calculations, scripts and notebook cells, each change and run allowed by a person;
- `writer`: synthesis from the ledger, with no new claims;
- `reviewer`: evidence, method and calculation checks;
- `judge`: compares a panel's reviews and gives no verdict.

The orchestrator itself only converses, plans, synthesizes and queries the ledger ([ADR-0012](docs/decisions/0012-orchestrator-postures-and-subagent-runtime.md)).

For a claim that matters, `review_panel` runs two to five blind reviewers, on different models where available. The `judge` then maps where they agree and disagree, and each review stays in the ledger as its own check. Code work goes to [gentle-pi](https://github.com/Gentleman-Programming/gentle-shell) as a separate Pi process in its own repository. A review finding stays `addressed` until a different reviewer passes a later revision (`ledger_findings`).

The package loads **its capabilities as tools, but declares only two to the model** (`capability_search` and `capability_describe`), plus the delegation tools. A capability's tool appears when the model describes that capability, so the model's context stays small. Anything that changes the scientific record (promoting a claim, retracting a source, joining keywords into a concept, accepting a candidate, recording checks) asks a person first: the agent can ask, it cannot decide. Provider keys are typed by a person into a dialog or set in the environment, never passed through the model.

Prompts: `/lit-review`, `/audit-claim` and `/draft`. Delegated work and panels run inside the desktop application, with the models chosen in its Settings. In Pi alone the package loads, and the agent does the work itself:

```text
pi -e ./packages/harness
/lit-review "adaptive mesh refinement for elliptic problems" ./library
```

## Try it

Everything runs in an isolated container with Node, Pi, Poppler, pandoc and GROBID; nothing of your own Pi configuration is touched.

```text
docker/devcontainer.sh build     # once
docker/devcontainer.sh init      # clone, install, typecheck
docker/devcontainer.sh test      # 1,100+ tests, typecheck, lint
docker/devcontainer.sh pi        # Pi with the package loaded
```

Without an agent, the `research` command opens an existing record: `research check`, `research handoff`, `research build <template>` ([`packages/cli`](packages/cli/README.md)).

## The desktop app (Kinquiria 0.1.0)

A desktop workbench over the same records: library, reader, notebooks, manuscripts with a LaTeX build, maps and notes, and an agent. It runs from source today; no installer is published (the Linux AppImage configuration is in `packages/workbench-app/electron-builder.yml`, built by `pnpm --filter @kinquiria/workbench-app package:linux`, and has not been installed on a clean machine).

```text
pnpm install
pnpm ui                    # opens the app; `pnpm ui <folder>` opens a project folder
```

First steps:

1. **New project** (or **Open project**) on the Start screen. A project is a folder with `.kinquiria/project.yaml`; everything the application keeps (ledger, library, notes, settings) lives under `.kinquiria/`, and the rest of the folder is yours. A project made by an earlier version is migrated once, after you confirm, with a journal and a backup of every file it rewrites.
2. **Library**: import a `.bib` file or a folder of PDFs, or search the open databases in Discover. Full texts are fetched only from open-access routes; a publisher page that shows an anti-bot check is reported, never worked around.
3. **Notebooks, manuscripts and maps** are found by file type anywhere in the project. A manuscript builds with `latexmk` or Tectonic (Settings > Editor and LaTeX offers to detect or fetch one, with confirmation); `\kqfigure`, `\kqtable`, `\kqvalue` and `\kqcite` bring kept outputs, ledger values and source passages into the text.
4. **Agent**: connect a model provider in Settings. Changes it proposes to a manuscript or a note are shown and applied only when you accept them.

Not in 0.1.0: the ledger page with claims and checks, manuscript review (comments, tracked changes), the command palette, native context menus, and the notes graph. They are drawn in the app as unavailable, with the reason. The scope is [ADR-0066](docs/decisions/0066-first-version-scope.md) and the work log is [`odd/tasks/v1-close.md`](odd/tasks/v1-close.md).

## Packages

| Package | Purpose |
| --- | --- |
| [`core`](packages/core) | Entity, event, check, locator and capability contracts. |
| [`ledger`](packages/ledger) | Durable, recoverable ledger: transactions, drift detection, checks, lineage and impact, handoff. |
| [`library`](packages/library) | Bibliographic ingestion and identity, descriptors, text extraction, retrieval, reference trees, bibliometrics. |
| [`discovery`](packages/discovery) | Query language, eight provider connectors, credentials, full-text acquisition. |
| [`writing`](packages/writing) | Traceable manuscripts that fail closed. |
| [`compute`](packages/compute) | Grant-bound, recoverable Runs: a fail-closed local sandbox and a simulated remote backend. |
| [`driver`](packages/driver) | Our adapter over the Pi SDK (typed events, forwarded dialogs) and a scripted driver for deterministic tests. |
| [`harness`](packages/harness) | The Pi package: orchestrator, postures, tools, review lenses, prompts, skill. |
| [`cli`](packages/cli) | `research check | handoff | build`. |

## The core idea: lineage, not a truth badge

A `Claim` links through an `EvidenceLink` to a versioned source or asset and a locator. Runs connect inputs and executed analysis to artifacts. The queries are **lineage** (what supports this?) and **impact** (what depends on a changed input?). Removing support invalidates dependent checks or calls for reassessment; it does **not** automatically make a claim false.

| Check dimension | What a scoped result can establish | What it cannot establish |
| --- | --- | --- |
| Locator validity | A particular locator resolves against a particular asset version | That the passage entails the claim |
| Semantic support | A recorded assessment of a claim–evidence relation | Universal truth or absence of counterevidence |
| Execution reproduction | An executed comparison meets a declared tolerance | That the method is scientifically appropriate |
| Methodological assessment | A review under a declared domain profile | A general guarantee of scientific validity |

Each check records its subject/input revisions, procedure, reviewer or tool, limitations and result: `pass`, `fail`, `inconclusive` or `not_run`. There is **no global scientific `verified` state**. Different agent identities or model families do not guarantee independent judgment; reviewer context/exposure and possible shared errors must be recorded.

Temporary session work becomes a durable research record only through explicit promotion. Pi is the first host, but records must remain interpretable without its sessions. Records are readable entity files plus append-only events and a rebuildable index, with an explicit recovery protocol; durability is tested on one machine and one local filesystem, and a second writer is refused rather than coordinated.

## Status and limits

Experimental prototype, unreleased (all packages `0.0.0`; APIs may change). 1,300+ tests pass on Node 22 and 24. The flow above was run against real services (five free databases, Scopus, Crossref, ORCID, arXiv, Elsevier open access) and, with a real model, the lazy tools, the verifier, the scout, the skill and the refusal to write without a person; the records of those runs are in [`odd/tasks/`](odd/tasks) (`live-run.md`, `first-model-runs.md`).

**The orchestrator** was run once with real models (NaN, in the dev container; [`experiments/orchestrator-e2e/`](experiments/orchestrator-e2e/README.md)):

- **Passed:** Pi loading the package and its six agents, gentle-pi as a separate process, and refusing to record checks without a person.
- **Failed:** delegation, the blind panel and the thinking audit. Children returned reports that did not conform, and the run went over its token budget.

A rerun after the conformance fix stayed within its budget (93k of 150k tokens, [`experiments/orchestrator-e2e/rerun/`](experiments/orchestrator-e2e/rerun/README.md)):

- **Passed:** delegation to the scout on the first try; two blind verifiers with valid reports; recording their checks in the ledger and reading the findings back.
- **Failed:** the judge and the thinking audit. After the fixes, a final run ([`experiments/orchestrator-e2e/final/`](experiments/orchestrator-e2e/final/README.md)) passed both: the judge completed a validated map of the panel, and a worker's raised thinking level was recorded.

Not yet shown to work: IEEE Xplore, Web of Science and SpringerNature open access (implemented from documentation, no key to test with); CORE and Elsevier's PDF route, ROR and ORCID-alias lookups (tested with documented responses only); importing an export into VOSviewer; the Pi driver and the code session's grounding pack in a live session; a person answering the confirmation dialogs in Pi; a human reuse test of a record (#58) and human review of the writing (#60). Relevance is decided by a person: there is no source classifier yet. The design stance, the milestones M0–M6 and what each did and did not show are in [`docs/background.md`](docs/background.md); the detailed design is [ARCHITECTURE.md](ARCHITECTURE.md) and the decisions are in [`docs/decisions/`](docs/decisions/README.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Contributor Covenant](CODE_OF_CONDUCT.md). This README describes what has been built and tested; when a feature is finished and verified, it is updated here in the same change.

## License and citation

[MIT](LICENSE). Third-party components retain their own licenses; see [ARCHITECTURE.md](ARCHITECTURE.md) for the reuse discussion. To reference this work, use [CITATION.cff](CITATION.cff).
