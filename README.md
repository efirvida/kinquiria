# gentle-science

**A proposed research harness, with [Pi](https://github.com/badlogic/pi-mono) as its first host.** The design explores a portable ledger connecting scientific claims to versioned evidence, local analyses and review records.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Status: experimental prototype](https://img.shields.io/badge/status-experimental%20prototype-orange)](#status)
[![CI](https://github.com/efirvida/gentle-science/actions/workflows/ci.yml/badge.svg)](https://github.com/efirvida/gentle-science/actions/workflows/ci.yml)

## Status

**Experimental prototype, unreleased (all packages `0.0.0`).** Every milestone M0–M6 has been exercised once, mostly on single real papers, and each has open gates (see [Roadmap](#roadmap)). The packages are TypeScript libraries with tests. A minimal `research` CLI checks, hands off and builds an existing record ([`packages/cli`](packages/cli/README.md)); creating a record still requires writing code. [`packages/harness`](packages/harness/README.md) is a Pi package with lazily exposed tools, two agent definitions, a skill and a prompt; it has been loaded in Pi 1.4.0 and its tools registered, but **no model has ever called them, no provider has been contacted, and no subagent runtime has loaded the agents** (see `odd/tasks/` for what each unit did and did not observe). Contracts follow [ADR-0001](docs/decisions/0001-scoped-versioned-checks.md) (scoped checks, no global `verified`) and [ADR-0006](docs/decisions/0006-structural-locators.md) (structural locators).

[ARCHITECTURE.md](ARCHITECTURE.md) provides the detailed design. The [decision records](docs/decisions/README.md) distinguish accepted design intent from reversible defaults and untested hypotheses. References and reviews in the experiments are agent-authored or LLM-judged unless stated; no human-validated benchmark, population result or measured advantage over manual work is claimed.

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
| Hypothesis | The ledger improves auditing and later reassessment enough to justify its full lifecycle cost | M0b gave cautious continuation, not evidence of benefit; the equal-output manual/system comparison has not run |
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

Each milestone has run once. "Observed" is what the recorded evidence shows; "Open" is what its exit criterion still lacks. Details and limits live in `odd/tasks/` and each `experiments/*/README.md` or report.

| Milestone | Objective | Observed | Open |
|---|---|---|---|
| **M0a** | Guarantee contract | Check dimensions, outcomes, revision binding and structural locators frozen in `packages/core`; references frozen before outputs | References are agent-authored expectations, not independent human ones |
| **M0b** | Dogfood falsification | Round 1 (one paper): **revise**. Round 2 (three papers, 23/24 agreement with frozen expectations): **cautious continuation, budget fragile** (1/3 articles within 300 s) | No population claim; manual vs system comparison not run |
| **M1** | Identity + durable integrity | `packages/ledger`: recoverable transactions, drift detection, conflict preservation, revision-bound checks, readable export; an exclusive writer lock refuses a second writer | One writer at a time, enforced only on one host's local filesystem |
| **M2** | Bibliography + bounded extraction | `packages/library`: one ingestion path, indexed citation queries. M2b: native table **pass**; formula-to-LaTeX **fail** natively, UniMERNet probe 5/6 (6/6 only after an outcome-aware reference correction) | Formula backend decision; render/mathematical validity `not_run` |
| **M3** | Calibrated local computation | One figure → table → analysis, bit-exact reproduction; original verdict **fail** (2/3). The correction pass found that the failing cell came from a clamped extrapolation of an occluded marker; on frozen levels it is **inconclusive** (shell end not observed), comparators not relaxed. The deliberately invalid case reproduces and fails | No human validation of the reference; no ledger Run/Artifact or `estimated: true` (#34) |
| **M4** | Handoff/reuse | Resumable handoff listing every claim, link, check, never-run dimension and run. Reuse test on the real M6 record with fresh LLM strangers: 4/7 → 6/7 after fixes, 0 misleading. Gate **fail** (frozen 7/7): reusable-sentence item. After #57 (statable claims, evidence in the export) on a second paper: round C **fail** 5/7 (a wrong expectation; the stranger found an export defect, fixed), round D **pass** 7/7, 0 misleading, with fact-checked expectations | Not tested with a human (#58) or on a second host |
| **M5** | Demand-driven extensions + remote compute | `packages/compute`: grant-bound recoverable Runs against a simulated backend; native PPTX extraction (the one unreadable format found in 52 PDFs + 1 deck). **Closed as not activated** (2026-10-23): no remote-compute demand, and ADR-0003 conditions extensions on the M4 gate (#58), still open | No real provider. Reopen on a real job beyond local resources, an authorized destination and budget, and #58 passed ([task](odd/tasks/m5-extensions-and-remote-compute.md)) |
| **M6** | Traceable writing | `packages/writing`: pinned placeholders, fail-closed drift, disclosed counter-evidence/limits, refused attribution to a refuting source; html/docx/PDF on two real papers. Blind semantic review by two LLM judges: 4/4 on the first; on the second (expectations frozen first, one planted unfaithful claim) frozen gate **pass**, 5/5 links and the planted claim flagged | Judges are LLMs, not the owner; both papers agent-chosen, same field; human review prepared, not run (#60) |

Broad connectors, specialized viewers, multi-backend execution, sophisticated memory/vector search and simultaneous collaboration remain deferred. The minimal CLI (#56) now lets someone else open an exported record without code; the next gap is that human reuse test (#58).

## Repository layout

```text
gentle-science/
├── ARCHITECTURE.md       detailed design proposal (Spanish)
├── packages/
│   ├── core/             entity, event, check and locator contracts
│   ├── ledger/           durable ledger, checks, lineage/impact, handoff
│   ├── library/          bibliographic ingestion and citation index
│   ├── discovery/        literature search connectors, credentials, full-text acquisition
│   ├── compute/          grant-bound Runs (simulated backend only)
│   ├── writing/          traceable manuscripts
│   ├── cli/              `research check | handoff | build`
│   └── harness/          Pi package: tools, agents, skill, prompt (never run with a model)
├── experiments/          one directory per milestone case, with results and limits
├── docs/decisions/       accepted design intent, alternatives and limitations
└── odd/tasks/            per-milestone specs, tasks and evidence logs
```

No package is released; APIs may change without notice.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Contributor Covenant](CODE_OF_CONDUCT.md). Each milestone's open gates (see [Roadmap](#roadmap)) are good places to start.

## License and citation

[MIT](LICENSE). Third-party components retain their own licenses; see [ARCHITECTURE.md](ARCHITECTURE.md) for the reuse discussion. To reference this work, use [CITATION.cff](CITATION.cff).
