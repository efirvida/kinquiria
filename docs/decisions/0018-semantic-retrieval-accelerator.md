# ADR-0018 — Semantic retrieval as a derived accelerator, gated by a measured lexical failure

**Date:** 2026-10-25
**Status:** Proposed (owner wants LanceDB; the gate in decision 1 is not yet met)
**Implementation:** no embeddings. Lexical retrieval only (`packages/library/src/retrieve.ts`, ADR-0007), ranked by any content term since #192. A first spike ran on 2026-10-25: `experiments/rag-spike/` (result below).
**Supersedes:** —
**Related:** [ADR-0007](0007-grounded-retrieval.md) (contract, trigger, one derived index); [ADR-0013](0013-desktop-workbench.md) decision 17; [ADR-0002](0002-recoverable-portable-ledger.md)

## Context

ADR-0007 fixed the retrieval contract and made lexical search (SQLite FTS5) the first signal. It allows embeddings only when a recorded case shows lexical retrieval missing evidence that is present in the corpus, and it asks that an engine choice rest on a measurement on a real library plus a rebuild-from-records test. The owner now wants LanceDB as the vector store.

Checked on 2026-10-25: `@lancedb/lancedb` 0.40.0 and `apache-arrow` are Apache-2.0. Not checked or known to be limiting: there are no macOS Intel binaries; the licence and size of the embedding model are the real open question; behaviour with a library of thousands of sources is unmeasured.

## Decision (proposed)

1. **The gate stays.** Embeddings are built only after a spike records at least one set of real queries on which lexical retrieval misses evidence present in the corpus. If the spike finds no such case, this ADR is closed as "not needed yet" and nothing is built.
2. **The spike comes first and is disposable.** It lives in `experiments/`, uses the owner's real library (not synthetic fixtures), and measures, on the same labelled queries, FTS5 alone against FTS5 plus vectors fused by RRF: recall at k, the misses each one has alone, indexing time, index size, and a full rebuild from the records.
3. **The vector index is derived and discardable.** One index behind `retrieve` (ADR-0007, "one derived index"). Deleting it and rebuilding from the records must give a working system. The records stay the only truth.
4. **Lexical remains the fallback.** If the vector index is missing, stale, built with another model, or the native binary is unavailable (for example macOS Intel), `retrieve` answers lexically and sets `degraded` with the reason. It never fails closed on the absence of vectors.
5. **Embeddings go inside the existing tools.** They are added inside `library_retrieve` and `workspace_search` (ADR-0013 decision 17), so the orchestrator and code sessions get them with no change of contract. `no_evidence` and `degraded` keep their meaning.
6. **The embedding model is chosen on licence first.** Candidate models are compared on licence, size, languages (the owner's corpus mixes Spanish and English), and whether they run locally. Results from different models are declared non-comparable (ADR-0007 decision 5): a model change marks the index stale.
7. **LanceDB is a candidate, not a decision.** The spike also tries the alternative already named in ADR-0007 (`sqlite-vec` in the existing SQLite file), because one file is simpler to keep consistent. The choice follows the measurement.

## Spike result (2026-10-25, first run)

29 queries over the owner's 52 PDFs (3,462 chunks); details and limits in `experiments/rag-spike/README.md`. Sources found in the top 5: production lexical 4, BM25 with OR of the terms 24, vectors 20, fusion 25.

- The recorded failure is mostly the lexical retriever itself: it required every query term in one block, so it returned nothing for 25 of 29 queries. Fixed without embeddings in #192: production `retrieve` now ranks by any content term and finds 23 of 29 in the top 5.
- On top of a fixed lexical search, vectors added one query in five of the misses and helped the four Spanish-to-English queries; they missed an exact-term query. Cost: 38 minutes of CPU to embed 3,462 chunks.
- The gate of decision 1 is therefore **met only weakly**: for cross-language and some paraphrase queries, not for the general case. The queries are the agent's, unreviewed, and n is small.

Proposed next steps, in order: (a) a separate task to change production `retrieve` to a ranked OR with stop words, measured on these queries; (b) the owner reviews or replaces the queries; (c) re-run the vectors against the fixed lexical search, with a GPU or a smaller corpus, only if cross-language retrieval matters to the owner.

## Rejected alternatives

- **Build LanceDB now, measure later.** Rejected: ADR-0007 requires a recorded failure first; building ahead of it adds a native dependency and a second store for an unobserved need.
- **A server vector database (for example pgvector).** Rejected for now: gives up "portable and no server" and is not evaluated.
- **Hosted embedding APIs.** Rejected as the default: sends the owner's library text to a third party. Possible later as an explicit, per-project opt-in.

## Consequences

### Positive
- No dependency is added until a failure is shown.
- The spike also yields the first labelled retrieval queries, which are useful for any later change.

### Negative
- Delays the feature the owner asked for by one spike.
- The labelled queries need the owner's judgement about what evidence "should" have been found.

## Reconsideration triggers

- The spike shows no lexical miss: close without building.
- The library grows to where FTS5 latency is not acceptable (ADR-0007 trigger).
- A model with an acceptable licence is not found: stay lexical.

## Compliance

Complies with ADR-0007 (contract, trigger, derived index, degraded flag), P2 (the index is not truth) and ADR-0001 (retrieval is not support).
