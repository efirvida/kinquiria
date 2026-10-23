# M7 — grounded retrieval + external discovery
Objective: ADR-0007 / ADR-0008 — answers drawn from the knowledge base go through a locator-bearing retrieval capability, and external literature enters only via the ADR-0005 pipeline. Branch: to be created from `main` after M2 closes; no push/PR/merge.
Status: **planned, not started.** Depends on the CLI/Pi entry point (README: "next gap"), which does not exist yet.

## Specs

- **S1** — `retrieve(query, scope)` over library + ledger text: SQLite FTS5, RRF only when more than one signal exists. No embeddings unless a recorded lexical failure triggers them (ADR-0007 trigger).
- **S2** — Every hit carries source ID, asset version/hash, structural locator (ADR-0006), matched span and signals. A hit without a resolvable locator is not returned as evidence.
- **S3** — Empty/below-threshold ⇒ `no_evidence`, treated as `not_run` for semantic support. Never a grounded-looking free-recall answer.
- **S4** — `degraded` with reason: incomplete index, stale asset version, abstract-only text, changed embedding model (non-comparable, never averaged).
- **S5** — Retrieval writes no `EvidenceLink` assessment; the index is rebuildable from durable records and deleting it loses no evidence.
- **S6** — Discovery connector: findpapers as a pinned local subprocess emitting JSON; results enter as pending candidates through normalize → resolve → admit; its dedup is advisory.
- **S7** — Per-record provenance (provider, query, date, tool version, snowball depth/direction); coverage record lists providers that answered/failed/were rate-limited; empty result is not absence. Network, key names and budget need an explicit grant; no key values in records.
- **S8** — Discovery creates no claim support.

## Tasks

- **T1** | S1–S5 | test-first | pending — RED: ungrounded answer is labeled; hit without locator rejected; `no_evidence` propagates as `not_run`; index deletion + rebuild yields identical results
- **T2** | S1,S4 | pending — degraded cases: abstract-only record, stale asset version, partial index
- **T3** | S6–S8 | pending — evaluate findpapers by execution first (license at pin time, JSON shape, rate limits); then connector. Acceptance: rerun does not increase Sources/authorships/CitationEdges; a provider failure appears in coverage and does not abort others; DOI/title conflict stays pending
- **T4** | S1 | pending — benchmark lexical retrieval against a real owner case (`_tmp_/papers/`) with frozen expectations before any embedding decision; use the owner's `referencias.bib` as the real import case
- **T5** | S6 | pending — if findpapers fails T3, fall back to TypeScript Crossref/OpenAlex clients

## Log

- **L1** — Created 2026-10-23 from the review of storm, RAG-Anything, findpapers, LightRAG, XScientist, Awesome-AI-Scientist, academic-research-skills, graph-adversarial-learning-literature, PaperOrchestra (READMEs and structure only; none executed). Deferred on purpose: LightRAG/RAG-Anything (index would become the store), STORM (wiki generation, opposite workflow), XScientist (compare protocol contracts at M4/M5 only).
- **L2** — Constraint: academic-research-skills is CC BY-NC 4.0, so its text/code is not copied into this MIT repo; only ideas (claim-vs-source audit, failure-mode checklist, calibration against a gold set) inform M6 semantic-check design.
- **L3** — Limits: ADR-0007/0008 are Proposed; no benefit of retrieval over unguided answering is measured; findpapers quality unknown.
