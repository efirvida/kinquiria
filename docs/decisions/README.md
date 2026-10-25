# Architecture Decision Records

These records capture accepted **design intent**, alternatives and costs—not implementation or experimental proof. The detailed proposal remains in [ARCHITECTURE.md](../../ARCHITECTURE.md).

## Current records

| Record | Status | Read for |
| --- | --- | --- |
| [0001 — Scoped versioned checks](0001-scoped-versioned-checks.md) | Accepted design intent | Four check dimensions; no global scientific `verified`; reviewer limitations |
| [0002 — Recoverable portable ledger](0002-recoverable-portable-ledger.md) | Accepted design intent | Readable files, events, derived index and explicit recovery/conflict cases |
| [0003 — Incremental validation roadmap](0003-incremental-validation-roadmap.md) | Accepted planning intent (M0b amended) | M0a contract and M0b dogfood on one real paper before M1–M6 expansion |
| [0004 — Local-first scientific extraction](0004-local-first-scientific-extraction.md) | Accepted design intent | Optional conversion; native tables, calibrated charts and equations; untested candidates and explicit permissions |
| [0005 — Canonical bibliographic ingestion](0005-canonical-bibliographic-ingestion.md) | Accepted design intent | Shared resolver, stable identity, idempotent graph admission, pending conflicts and reversible corrections |
| [0006 — Structural locators](0006-structural-locators.md) | Proposed (pending M0-lite) | W3C selectors; structural address decides, quote is asymmetric evidence; preliminary spike observation |
| [0007 — Grounded retrieval](0007-grounded-retrieval.md) | Proposed | Retrieval as a capability; lexical first (FTS5+RRF); locator-bearing hits; `no_evidence` and degraded flag; retrieval is not support |
| [0008 — External discovery connector](0008-external-discovery-connector.md) | Proposed | own Node.js provider connectors (injectable HTTP) entering only via ADR-0005; coverage declared; discovery is not support |
| [0009 — Named libraries with a resolution path](0009-named-libraries-with-resolution-path.md) | Accepted design intent (not implemented) | Library scoping (OQ16); `library_id` in the reference identity; cross-library dedup is a view |
| [0010 — Acquisition and enrichment](0010-acquisition-and-enrichment.md) | Proposed | One path for import and discovery; always enrich against databases; full text as hashed Assets in any supported format; lawful access; bounded recursive expansion |
| [0011 — Authors, institutions and keywords](0011-authors-institutions-and-keywords.md) | Proposed | Layered normalization; proposals for the ambiguous; ORCID/ROR; affiliation on the authorship; reference tree and bibliometrics as derived views with denominators |
| [0012 — Orchestrator, postures and subagent runtime](0012-orchestrator-postures-and-subagent-runtime.md) | Accepted design intent (spike passed) | Orchestrator does no domain work, delegates by task kind; postures with per-task thinking; on-demand blind panels and a judge; writing as a flow; gentle-pi as a subprocess; pi-subagents behind an adapter with an exit to our own runtime |
| [0013 — Desktop workbench](0013-desktop-workbench.md) | Proposed (no spike run) | Electron shell with a React UI; Pi SDK behind our driver in a utility process, MessagePort to the UI, no TCP port; agent writes as proposals; LaTeX canonical with a sidecar review layer; one notes system (Markdown, anchored notes, index) shared by maps, reader and agent; JSON Canvas maps; Jupyter kernels; one visualization layer (ECharts, HTML canvases, three.js and Kepler.gl in plugins); pixi toolchains; sandboxed agent execution |
| [0014 — Agent access to workspace knowledge](0014-agent-access-to-workspace-knowledge.md) | Proposed (no spike run) | Agent pulls, nothing pushed: ids-and-counts context card, explicit mentions, bounded `workspace_search`/`read`/`neighbors`, delegated sweeps, proposals bound to revisions, reads recorded |
| [0015 — Deterministic UI testing](0015-deterministic-ui-testing.md) | Proposed (no test written) | Playwright only (Electron, components, contracts, visual + aria + axe); `ScriptedDriver` replays recorded agent scripts, no model calls; fixed network, clock, seeds, fonts and data; mockups tested now |
| [0016 — Ledger and code harness](0016-ledger-and-code-harness.md) | Accepted design intent | Two loops, one bridge (the `Run`); the ledger is the only epistemic authority; the oracle gates, the review informs; gentle's lenses are never extended (evidence re-checked 2026-10-25) |
| [0017 — Open problems and their resolutions](0017-open-problems-and-their-resolutions.md) | Proposed (no spike run) | Coverage gaps versus field gaps; open problems in the ledger with a required scope; `poses`/`reaffirms`/`addresses`/`resolves`/`disputes`/`opens` links with locators; no stored status; the map organises itself from proposals and a person confirms later; gap analysis as a `scout` task per theme; the classifier reads a quoted, verdict-free analysis, not a title; a `problem-relation` family behind the #165 gate |
| [0018 — Semantic retrieval as a derived accelerator](0018-semantic-retrieval-accelerator.md) | Proposed (gate: a measured lexical miss) | Embeddings only after a spike on the owner's real library records a lexical failure; one derived, discardable index; lexical fallback with `degraded`; vectors inside `library_retrieve`/`workspace_search`; LanceDB and `sqlite-vec` compared, model chosen by licence first |

The original decisions D1–D8 and principles P1–P11 are discussed in architecture §1.3 and §6. These ADRs record corrections to that proposal, not a second implementation specification. Architecture §7.4/§12/§24 concern checks and execution evidence; §11/§24 concern persistence; §20.1 and §21.5 concern defaults and sequencing.

Accepted commitments do not settle every implementation choice. ADR-0005 refines the portable bibliographic default to JSON/JSONL records/history and derived indexed SQLite, with YAML configuration; detailed serialization, recovery mechanics and UI remain future work. ADR-0004's tools are evaluation candidates, not adopted dependencies or measured improvements. The new ADRs include prospective acceptance examples, not executed tests; M0's 12 cases remain unchanged and pending. Utility, reviewer benefits and handoff practicality remain hypotheses. The skeleton types/schemas follow ADR-0001 and ADR-0006; persistence (ADR-0002) and bibliographic identity (ADR-0005) are not yet expressed in code.

## Adding a record

Use [0000-template.md](0000-template.md), named `NNNN-short-title.md`. Include context, the decision, rejected alternatives, positive **and negative** consequences, and compliance links. Distinguish acceptance of intent from measured evidence, and state default-reconsideration triggers.

Normal future development follows the repository contribution process. These preimplementation records are documentation-only corrections; no issue, implementation PR or experiment is claimed by their acceptance.

Each record carries an **Implementation** line saying where, if anywhere, it exists in the code. A record's *Status* says whether the intent is accepted; it says nothing about whether the code was run against the real world. Most of the integration code has been tested only with recorded or generated inputs; `odd/tasks/` says, per unit, what was and was not observed.
