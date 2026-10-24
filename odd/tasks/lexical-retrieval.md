# Lexical retrieval over extracted text (ADR-0007 decisions 1 to 7, first signal)
Objective: `retrieve(index, query, scope)` returns locator-bearing hits or `no_evidence`, with degraded reasons, over text extracted by the library's extractors.
Branch: `feat/library-lexical-retrieval` from `7867f7e`.

## Specs
- **S1** `buildRetrievalIndex(inputs)`: in-memory SQLite FTS5 (`node:sqlite`, loaded on first use; Node 22 prints one experimental warning, Node 24 does not), one row per extracted block. Derived: input order does not matter and rebuilding gives identical results.
- **S2** Every hit carries `sourceId`, `textAssetId` (hash of the extracted text), `extractor`, a `Locator` (`char=start,end`, RFC 5147, valid under `validateLocator`), the matched block text, section, kind, `score` (negated bm25) and `signals: ["bm25"]`.
- **S3** No match, or an empty query, is `status: "no_evidence"` with no hits. Query punctuation is never FTS syntax: each alphanumeric run is one quoted term (terms are ANDed).
- **S4** Degraded: hits from abstract-only text carry `degraded: "abstract-only"`; sources with no extracted text are listed in `degraded` as `no extracted text`.
- **S5** `scope.sourceIds` restricts hits; `limit` is capped at 100.

## Not done
RRF fusion (only one signal exists), a persisted index file and freshness check against current asset hashes, reading the inputs from the library/ledger and stored blobs, exposure as a Pi tool and manifest, embeddings. Retrieval is not support: nothing here writes an `EvidenceLink` or a check.

## Log
- **RED**, container, with `retrieve.ts` and its export removed: `src/retrieve.test.ts(6,3): error TS2305: Module './index.js' has no exported member 'buildRetrievalIndex'` (deviation: observed by removing a finished implementation).
- **GREEN**, container: library 238/238 (231 + 7); full suite and lint below.
