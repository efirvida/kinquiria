# ADR-0007 — Grounded retrieval as a first-class capability, lexical first

**Date:** 2026-10-23
**Status:** Accepted (2026-11-24, the maintainer approved the audit). History: Proposed (design intent only).
**Update (2026-10-28):** the persisted derived index, multi-formulation queries, optional vectors and the no-evidence signal are decided in [ADR-0018](0018-semantic-retrieval-accelerator.md) decisions 8 to 11 from a measurement on the app's test library; the engine question "one derived index, engine undecided" is answered: one SQLite file with FTS5 and BLOB vectors, `sqlite-vec` as an accelerator.
**Implementation (rewritten 2026-11-24 to match the code):** `packages/library/src/retrieve.ts` (the `retrieve` contract: status `ok` or `no_evidence`, `degraded` notes such as `abstract-only`, locator-bearing hits) and `packages/library/src/retrieval-index.ts` (the persisted derived index; formulations merged by `reciprocalRankFusion`; optional vectors per ADR-0018), with tests `retrieve.test.ts` and `retrieval-index.test.ts`; the tool `library_retrieve` in `packages/harness`. (Replaces the 2026-10-24 text "lexical only, no fusion, no embeddings, no persisted index", which the code no longer matches.)
**Supersedes:** —
**Related:** [ARCHITECTURE.md, derived indexes](../../ARCHITECTURE.md#derived-indexes); [ADR-0001](0001-scoped-versioned-checks.md); [ADR-0005](0005-canonical-bibliographic-ingestion.md); [ADR-0006](0006-structural-locators.md)

## Context

The architecture treats embeddings and graph indexes as optional, rebuildable accelerators ("the truth never lives there") and defers building them until a need is observed. It inherits hybrid retrieval with RRF fusion, declared signals and a degraded flag from an earlier project. It does **not** define retrieval as a capability that a model must go through before answering from the knowledge base. `packages/library` has a citation index but no retrieval API, so today nothing forces an answer to be grounded in indexed material.

Retrieval is necessary but not sufficient for faithfulness. A retriever can return the wrong passage or nothing; a model can cite a real source for something it does not say; and an incomplete index turns "unknown" into a confident answer. Load-bearing: retrieval output must remain evidence-addressable (ADR-0006) and checkable (ADR-0001), never a truth badge.

## Decision

1. **Retrieval is a capability.** Any answer, claim draft or manuscript statement drawn from the knowledge base goes through `retrieve(query, scope)`. Free-recall answers are marked ungrounded.
2. **Lexical first.** Start with SQLite FTS5 over library and ledger text, fused by RRF where more than one signal exists. Embeddings are added only when a recorded case shows lexical retrieval failing (reconsideration trigger below).
3. **Every hit is addressable.** A result carries source ID, asset version/hash and a structural locator (ADR-0006), plus the matched span and the signals that produced it. A hit without a resolvable locator is not returned as evidence.
4. **No retrieval is a visible outcome.** An empty or below-threshold result yields `no_evidence`, which downstream treats as `not_run` for semantic support. It never licenses a free-recall answer presented as grounded.
5. **Degraded flag with reason.** Incomplete index, stale asset version, missing full text (abstract-only), or a changed embedding model sets `degraded` with the reason. Results from different embedding models are declared non-comparable, not averaged.
6. **Retrieval is not support.** A hit establishes only that text exists and where. Whether it supports a claim is a separate semantic-support check (ADR-0001). Retrieval output never writes an `EvidenceLink` assessment by itself.
7. **Index is derived.** The index rebuilds from durable records; deleting it loses no evidence.

## Options considered

### Option A — Defer all retrieval until observed need (the first design)

- **Pros:** no speculative infrastructure.
- **Cons:** nothing obliges grounded answers; the knowledge base can be bypassed.
- **Rejected because:** the deferral applies to *embeddings*, not to the retrieval contract itself.

### Option B — Adopt a full RAG framework (LightRAG, RAG-Anything)

- **Pros:** graph and multimodal retrieval ready-made.
- **Cons:** the index becomes the knowledge store, inverting the authority rule; extraction and locators would be owned by the framework instead of ADR-0004/0006; Python service dependency; unmeasured gain here.
- **Rejected because:** conflicts with index-as-cache and locator ownership. Revisit selectively as a component if the trigger below fires.

### Option C — Embeddings from day one

- **Pros:** semantic recall for paraphrase.
- **Cons:** model-version drift, reindex cost, nondeterminism, no demonstrated need at under 1k entities.
- **Rejected because:** no recorded case of lexical failure.

### Option D — Lexical-first contract with optional accelerators (chosen)

- **Pros:** deterministic, rebuildable, cheap, same contract if embeddings are added later.
- **Cons:** weak on paraphrase and cross-language queries.

## Consequences

### Positive

- Grounding becomes enforceable and testable; ungrounded answers are labeled.
- Locator discipline extends from claims to retrieval.
- The contract is stable if an accelerator is later added.

### Negative

- Lexical recall will miss paraphrases; users may see `no_evidence` for answerable questions.
- Retrieval over abstract-only records is shallow and must be flagged.
- The `no_evidence`/`degraded` plumbing adds surface area to every consumer.

### Neutral

- Does not reduce hallucination by itself; effect is unmeasured. A comparison against unguided answering is needed before claiming benefit.

## Language note (2026-10-24)

The lexical retriever (FTS5) is Node-native. If the embedding trigger below fires, there is no Node.js RAG to adopt: an embedding or graph accelerator may need a Python component until a Node implementation exists. That component stays behind the same `retrieve` contract and remains a rebuildable index, never the store of record. Discovery connectors (ADR-0008) are unaffected and stay in TypeScript.

## One derived index, not several (2026-10-24)

The records stay the only source of truth: JSON files that can be read, diffed and recovered without any program (ADR-0002). Everything that accelerates reading them (lexical search, bibliometric queries, and later vectors for retrieval) lives in **one** derived index with a stable interface (`retrieve`, the library queries), never in several stores that could disagree. The engine behind that interface is not decided here, and it is not needed yet: loading the whole library of 269 sources, 859 authors and 2,293 files takes 41 ms (measured 2026-10-24). Revisit when a library of thousands makes loading slow.

Candidates when it is needed, each with what was checked or not:
- **SQLite** (`node:sqlite`, already used for FTS5): one file, no server. Corruption risks that apply to this project are real and documented by SQLite itself: copying the file while it is open, especially in WAL mode, gives an inconsistent copy, and network or synchronized folders break its locking. Because the index is derived, a damaged one is deleted and rebuilt from the records; that makes corruption cheap, not impossible. Vectors would need a native extension (`sqlite-vec`); not evaluated here.
- **A server database** (for example Postgres with pgvector): robust with several writers, but gives up "portable and no server" and is not evaluated here.
- **An embedded vector or columnar store**: not evaluated.
A choice needs a measurement on a real library and a rebuild-from-records test, as the trigger below says.

## Reconsideration triggers

Add embeddings or a graph index when a recorded case shows lexical retrieval missing evidence that is present in the corpus, or when the corpus exceeds what FTS5 serves acceptably (the first design put that between 1,000 and 100,000 entities, an estimate that nobody measured).

## Compliance

Extends the design of indexes, memory and hybrid retrieval with a retrieval contract; complies with the rule that an index is not the truth ([ADR-0002](0002-recoverable-portable-ledger.md)), ADR-0001 (no global verified, retrieval is not a check) and ADR-0006. Suggested milestone: alongside the CLI/Pi entry point, before external discovery connectors.

## Corrections (2026-12-10)

Found by the audit of this date against the code and the later records. The text above is kept as history.

- "The engine behind that interface is not decided here": decided by ADR-0018 decision 8 (one SQLite file, FTS5 and BLOB vectors, `sqlite-vec` as accelerator; `packages/library/src/retrieval-vectors.ts`).
- The language note ("may need a Python component"): embeddings run in Node; there is no Python part.
- Option C's "no recorded case of lexical failure": one is recorded in ADR-0018 (cross-language queries, 2026-10-28).
- "Revisit when a library of thousands": measured in ADR-0018's update.
