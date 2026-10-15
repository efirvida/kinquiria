# gentle-science

**A proposed research harness, with [Pi](https://github.com/badlogic/pi-mono) as its first host.** The design explores a portable ledger connecting scientific claims to versioned evidence, local analyses and review records.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Status: design proposal](https://img.shields.io/badge/status-design%20proposal-blue)](#status)
[![CI](https://github.com/efirvida/gentle-science/actions/workflows/ci.yml/badge.svg)](https://github.com/efirvida/gentle-science/actions/workflows/ci.yml)

## Status

**Design proposal; scientific capabilities are not implemented and their semantics are not proven.** The repository contains planning documents and skeleton types/schemas, not an operational research system. The skeleton contracts follow [ADR-0001](docs/decisions/0001-scoped-versioned-checks.md) (scoped checks, no global `verified`) and [ADR-0006](docs/decisions/0006-structural-locators.md) (structural locators). They are types and validators, not an implementation.

[ARCHITECTURE.md](ARCHITECTURE.md) provides the detailed design. The [decision records](docs/decisions/README.md) distinguish accepted design intent from reversible defaults and untested hypotheses. No scientific M0 experiment has run, and no experimental validation or measured advantage is claimed.

## First user and workflow

The initial user is **a researcher auditing claims in an existing paper and its local analysis**:

1. Preserve the paper version and identify a claim with an exact evidence locator.
2. Assess whether that evidence supports the claim, retaining counterevidence and uncertainty.
3. Where local analysis exists, preserve the code actually executed, inputs, outputs, dependencies/environment and review profile; reproduce within declared tolerances.
4. Inspect lineage and ask which downstream claims or artifacts need reassessment when an input changes.

This narrow workflow tests the ledger thesis before broad search, remote compute or manuscript tooling. Bibliographic-only work remains possible; computational capabilities are optional, not a required research phase.

## The core idea: lineage, not a truth badge

A proposed `Claim` links through an `EvidenceLink` to a versioned source or asset and a locator. Runs connect inputs and executed analysis to artifacts. The intended queries are **lineage** (what supports this?) and **impact** (what depends on a changed input?). Removing support invalidates dependent checks or calls for reassessment; it does **not** automatically make a claim false.

| Check dimension | What a scoped result can establish | What it cannot establish |
|---|---|---|
| Locator validity | A particular locator resolves against a particular asset version | That the passage entails the claim |
| Semantic support | A recorded assessment of a claim–evidence relation | Universal truth or absence of counterevidence |
| Execution reproduction | An executed comparison meets a declared tolerance | That the method is scientifically appropriate |
| Methodological assessment | A review under a declared domain profile | A general guarantee of scientific validity |

Each check records its subject/input revisions, procedure, reviewer or tool, limitations and result: `pass`, `fail`, `inconclusive` or `not_run`. There is **no global scientific `verified` state**. Different agent identities or model families do not guarantee independent judgment; reviewer context/exposure and possible shared errors must be recorded.

Temporary session work becomes a durable research record only through explicit promotion. Pi is the first host, but records must remain interpretable without its sessions. The proposed persistence default is readable entity files plus append-only events and a rebuildable index, with an explicit recovery protocol—not an already-built consistency guarantee.

## Extraction and bibliographic identity

The proposed extraction order is **original structured data → geometric heuristics → local OCR/specialist ML → bounded human help → authorized cropped generalist vision**. Preserve original assets, version/hash, locators and conversion provenance. Local models still consume CPU/GPU/time and may be nondeterministic; record actual compute, human and monetary costs. No tool adoption or quality advantage has been measured here.

[ADR-0004](docs/decisions/0004-local-first-scientific-extraction.md) separates native table cells/headers/spans/units from calibrated chart estimates and uncertainty. Equations prefer version-matched TeX/MathML/JATS, otherwise cropped local mathematical OCR; raw and normalized LaTeX remain distinct. Syntax/rendering, fidelity and mathematical validity are separate assessments. MarkItDown is an optional local Python process/API candidate, not a proven replacement for Docling or scientific locator/table authority. Plugins, cloud processing and network access require explicit grants; dependencies and licenses/weights need evaluation.

[ADR-0005](docs/decisions/0005-canonical-bibliographic-ingestion.md) defines one normalize–resolve ingestion path before canonical admission. Stable internal Source IDs are distinct from external identifier aliases and import-scoped citekeys: different keys can identify one paper, while the same key can identify different papers. Reimports must not inflate canonical Sources, authorships or citation edges. Conflicting or fuzzy matches remain pending; authors are not merged by name and keyword equivalence is explicit. Original reference mentions and CitationEdges are separate from claim-level EvidenceLinks and collections.

Portable JSON/JSONL records with retained revisions/events are the proposed bibliographic authority; SQLite is a derived query index and YAML is configuration, not a second editable bibliography. Queries do not reparse papers/prose. Field provenance and reversible merge/split preserve version-bound evidence, never silently retargeting it. Deduplication within one library differs from view-only federation across independent libraries; read access grants no cross-library writes. Provider gaps remain visible: zero Crossref/OpenAlex references does not establish no citations. The ADRs contain prospective acceptance examples, not executed tests.

## Commitments, defaults and hypotheses

| Kind | Current position | Reconsideration trigger |
|---|---|---|
| Design commitment | Preserve provenance, counterevidence, uncertainty and revision-bound checks; never promote reproduction to scientific truth | An explicit design revision, not convenience during implementation |
| Reversible default | Pi first; readable files, append-only events, derived index; local execution first | Recovery or portability failures, or a demonstrated workflow need |
| Hypothesis | The ledger improves auditing and later reassessment enough to justify its full lifecycle cost | M0b dogfood on one real paper; the equal-output manual/system comparison is deferred until after M1 |
| Hypothesis | Separated reviewer contexts help detect errors | Blind/exposed results, including shared-error cases; no independence guarantee |

Before any future execution, declare and authorize file, network, secret and resource permissions. Proposed code is not an execution record. Artifacts should retain exact executed code, dependencies/environment, inputs, outputs, tolerances and review profile; alternative iterations and failed approaches must remain distinguishable.

## Comparison: lessons from Claude Science

Claude Science is a relevant documented workbench, not a straw competitor. Its [overview](https://claude.com/docs/claude-science) and [announcement](https://www.anthropic.com/news/claude-science-ai-workbench) describe scientific work with tools and computation. Its [artifact documentation](https://claude.com/docs/claude-science/artifacts) and [Reviewer documentation](https://claude.com/docs/claude-science/the-reviewer) motivate inspectable outputs and review alongside iterative work. [Modal's integration account](https://modal.com/blog/modal-integration-brings-scalable-compute-to-claude-science) describes scalable compute integration.

| Documented reference | Lesson adopted for this proposal | Boundary |
|---|---|---|
| Artifacts and workbench | Preserve provenance packages, executed versus proposed code, and alternative iteration branches | Packaging alone does not prove an analysis valid |
| Reviewer | Make incremental reviews inspectable and attach their scope and exposure profile | Review is evidence, not an independent truth oracle |
| Scientific tools and Modal integration | Reuse laboratory tools; authorize resource access and spending before execution | Remote compute is deferred until demand justifies it |

Our proposed emphasis is portable, claim-level lineage and dependency impact for the initial audit workflow. **Public documentation does not establish that Claude Science lacks these features**, and we have not run a comparative product evaluation. These sources are product/integration descriptions, not evidence of empirical superiority for either system. The utility comparison in M0b is manual versus the proposed system, not a competitor benchmark.

## How it composes

The design intends to reuse Pi for hosting, gentle tooling for bounded coding work and advisory software review, and research-method ideas such as Feynman's evidence-first reporting. These are proposed integration boundaries, not completed adapters. Scientific review remains distinct from software review. Existing laboratory tools should be integrated rather than rebuilt when their contracts suffice.

## Roadmap

All milestones below are **pending**, including M0a/M0b. Exit criteria are prospective gates, not observed results.

| Milestone | Objective | Prospective exit evidence |
|---|---|---|
| **M0a** | Guarantee contract | Freeze check dimensions, revision binding, abstention rules and human references before system judgments |
| **M0b** | Dogfood falsification | Evaluate 9 frozen cases on one real paper against frozen human references, with a time log; record go/revise/no-go |
| **M1** | Identity + durable integrity | Establish minimum stable-ID, idempotence and revision-binding contracts; demonstrate recovery, reconstruction, drift detection and conflict preservation |
| **M2** | Bibliography + bounded extraction | Exercise common import/resolution and indexed reference-graph queries; trace support/refutation to versioned locators; retain one native table and one bounded formula-to-LaTeX case |
| **M3** | Calibrated local computation | Trace one calibrated chart → estimated table → local analysis; retain uncertainty, full costs and exact execution records; reproduce within declared tolerances, not methodological validity |
| **M4** | Handoff/reuse | Another researcher can inspect and reuse a portable record without the originating session |
| **M5** | Demand-driven extensions + remote compute | Broader extraction/compute backends only for demonstrated needs, with permissions, budgets and provenance contracts |
| **M6** | Traceable writing | Manuscript assertions, numbers and figures trace to scoped evidence and artifacts |

Broad connectors, specialized viewers, multi-backend execution, sophisticated memory/vector search and simultaneous collaboration are deferred. See the [M0 protocol](odd/tasks/srh-m0-spike.md) before building ledger machinery.

## Repository layout

```text
gentle-science/
├── ARCHITECTURE.md       detailed design proposal (Spanish)
├── packages/
│   ├── core/             skeleton entity/event/capability contracts
│   ├── ledger/           planned durable ledger
│   └── harness/          planned Pi integration and method assets
├── docs/decisions/       accepted design intent, alternatives and limitations
└── odd/tasks/            durable planning and prospective validation protocols
```

Package boundaries are intended to permit independent evolution; they do not imply implemented or released capabilities.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Contributor Covenant](CODE_OF_CONDUCT.md). This design correction does not implement or experimentally validate the system.

## License and citation

[MIT](LICENSE). Third-party components retain their own licenses; see [ARCHITECTURE.md](ARCHITECTURE.md) for the reuse discussion. To reference this work, use [CITATION.cff](CITATION.cff).
