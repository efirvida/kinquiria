# The persisted retrieval index

Implements ADR-0018 decisions 8 to 11, ADR-0007 decisions 5 and 7, ADR-0029 decision 7. Code: `packages/library/src/retrieval-{chunks,index,vectors}.ts`, `embedding.ts`. The in-memory `buildRetrievalIndex`/`retrieve` of `retrieve.ts` is unchanged and shares its tokenizer, stop words and term helpers.

## One file, derived

`openRetrievalIndex(path)` opens (or creates) one SQLite file (`node:sqlite`). It is never the truth: a file that is corrupt, locked, from a newer schema or from another chunker version is deleted and recreated, not repaired. `rebuildRetrievalIndex` does the same on purpose. Nothing is written outside `path` and SQLite's own `-journal`.

| table | content |
| --- | --- |
| `meta` | `schema_version`, `chunker_version`, `embedding_model`, `embedding_dimension`, `no_evidence_floor`, `missing_text`, `vectors_rev`, `vec_rev` |
| `sources` | per source: text asset hash, extractor, chunker version, abstract-only (its invalidation key) |
| `chunks` | metadata per chunk: `chunk_id`, source, text asset, range, section, kind, regions |
| `chunk_text` | FTS5 over the chunk text, rowid = `chunks.id`; same tokenizer as `retrieve.ts` |
| `vectors` | `(chunk_id, model, dim, blob)`: L2-normalised little-endian Float32; the vector truth |
| `vec_chunks` | `vec0` table, only when `sqlite-vec` loads; derived from `vectors` |

## Invalidation

`syncRetrievalIndex(index, inputs)` is incremental, in one transaction. A source is skipped when (text asset hash, extractor, chunker version, abstract-only) is unchanged; replaced when it changed; deleted when it is no longer given or its text is gone (its vectors go with it). Sources without text are listed in `missingText`. A `chunkId` is the hash of source, text asset, range and `CHUNKER_VERSION` (the source is added to the spec's key so two sources with identical text never share an id). Title and section are columns, not indexed text.

## Retrieval

`retrieveFromIndex(index, { queries, limit, sourceIds, provider, match })`. Lexical: any-term BM25 per formulation (with `match: "all"`, the FTS5 query of each formulation is the AND of its content terms, so BM25 ranks only chunks that have every term of that formulation), merged by reciprocal rank fusion (k=60). With a provider and vectors of `provider.model`: the vector top-30 (best cosine over formulations) is the base ranking and `score = cosine + 0.1 * normalisedLexicalRank` (`fuseVectorFirst`, pure). With `match: "all"` the vector path is kept coherent by a filter, not a second query: a chunk that vectors rank but no formulation's AND-query finds (it lacks some terms) is dropped, so `all` never returns a vector-only hit; the default (`any`) is unchanged. Per source, at most 3 chunks. `no_evidence` only when no lexical support exists and there are no vectors or the top cosine is under the model's floor. Hits between the floor and `WEAK_BELOW` are `ok` and `weak`. A hit is `weak` when it shares under 34% of the query terms and its cosine is under the model's `WEAK_BELOW` line (0.851 for e5-small; `floor + 0.02` for a model with a floor and no line; any vector-less hit when the model has none).

## Two vector paths

The JS scan over the BLOBs always works (no binary). When `import('sqlite-vec')` loads (optional dependency), `vec0` is rebuilt from the BLOBs whenever `vectors_rev` moved, and answers the scan. Same top-k (tested, overlap >= 0.99); `vectorEngine` in the result says which one ran. Vectors of different models are never mixed: `embedMissing` with another model (or dimension) replaces them, and until then a provider of the new model sees `embedding model changed`.

## Degraded reasons

`no extracted text`, `abstract only`, `no vector index`, `embedding model changed`, `vectors missing for some chunks`, `vector engine fallback: ...`, `query embedding failed: ...`, `lexical only: vectors requested but unavailable`.

## Floor (recalibrated on the end-to-end evaluation)

`NO_EVIDENCE_FLOORS['Xenova/multilingual-e5-small'] = 0.78` and `WEAK_BELOW[...] = 0.851`. The first version took 0.851 from the English-query threshold of rag-eval's report; the end-to-end run (`tests/live/retrieval-eval.mjs`, `experiments/rag-eval/e2e-report.md`) showed that on Spanish questions over English papers that floor declared `no_evidence` for 15 of the 29 answerable queries whose words match nothing (their top cosine is 0.7875 to 0.8598).

The policy is **asymmetric on purpose**: a weak lead costs the agent one look, denying evidence that exists costs the answer. So the floor is the highest round value with zero false rejects on the answerable queries in every vector mode (Spanish only, and Spanish plus the English translation): 0.78, just under the lowest answerable cosine without lexical support, 0.7875. The false accepts that follow are accepted: on that data every unanswerable query (10) is answered `ok` (their top cosines are 0.795 and up, so the floor rejects none of them; it only stops text with no relation at all). The English-calibrated 0.851 is kept as `WEAK_BELOW`: between the floor and it the answer is `ok` with `weak: true`, a lead to check and not support. With the translation in `queries`, `weak` flagged 1 of 29 answerable top hits against 7 of the 10 unanswerable ones with hits; with the Spanish question alone it flags 20 of 29, which is honest (the words do not match across languages).

**Optimistic:** fitted on 39 agent-written queries (29 answerable, 10 unanswerable) over one 40-source library, with translations written by the same agent; the floor is consistent with that data and is not evidence that it generalises. The table, not the value stored in the file, is read at query time, so a recalibration reaches indexes already built. An unknown model has no floor.

## The service and the tools

`packages/harness/src/retrieval-service.ts` (`retrieveFromLibraryIndexed`) is what `library_retrieve` calls. The file lives at `<workspace>/.workbench/retrieval/<library id>-<12 hex of sha256(library root)>.sqlite`: the project's derived-data area, outside the ledger tree and the library root. It is synced incrementally at each call; when the catalogue object (`loadCatalogState`, cached until the watcher sees a change) is the one it was last synced from, nothing is read (a warm call is about 5 ms). Sources with no full text are indexed from their newest abstract (`abstract@1`, flagged abstract-only; five sources of the test library were invisible before). `queries` carries other formulations (the agent translates a non-English question); `embedLibraryIndex` fills the vectors and is never run by a retrieval call. A missing or unavailable provider (`createTransformersEmbedder`, `@huggingface/transformers` imported on demand, model read from the cache only) degrades to lexical with a note.

## Where the model is, and how it gets there

The service looks for the model in this order: `GENTLE_SCIENCE_EMBEDDINGS_DIR`, then `<app home>/models/embeddings` when that directory exists (app home is `GENTLE_SCIENCE_HOME` or `~/.gentle-science`, the rule the server uses). It never creates the directory and never downloads. With neither, the answer is lexical and `degraded` says `no vector index: no embedding model found (looked at ...)`, naming both places (ADR-0004: no implicit network).

The model arrives only when a person runs the script, which is the consent:

```sh
node scripts/provision-embeddings.mjs                    # prints model, licence (MIT), ~118 MB, destination; touches nothing
node scripts/provision-embeddings.mjs --allow-download   # downloads Xenova/multilingual-e5-small (q8) and verifies it
```

It lands in `<app home>/models/embeddings/Xenova/multilingual-e5-small/` with a `MODEL.json` (model id, licence, dtype, dimension, size, date). After downloading it reloads the files with the network off and embeds one sentence, which must come out with 384 dimensions. `@huggingface/transformers` is not a dependency: if it cannot be imported the script prints how to `npm install` it into a temporary directory and stops; pass that directory with `--module <dir>`. To remove the model, delete `<app home>/models/embeddings` (the index keeps its vectors until re-embedded, and retrieval degrades to lexical meanwhile).

## Chunk merging (`chunks@2`)

Consecutive small paragraphs (under 400 characters) of one section are merged into one chunk up to about 600 characters; tables, formulas, captions, abstracts and longer paragraphs stay their own chunk, and a heading still joins the paragraph after it. Changing the rule is a new `CHUNKER_VERSION`, so every persisted index rebuilds itself once. Lexical top-5 of the 24 base positives with `queries`: pdfjs texts 18 to 19 of 24, GROBID texts 20 to 20 (no regression); measured in [pdf-parser-migration.md](pdf-parser-migration.md#chunk-merging-chunks2-measured).

## Not done

A button or first-run prompt that runs the provisioning (the script exists; the UI needs a mockup), a background embedding job and its UI, `library_search_across` over the persisted index (it still uses the in-memory lexical retrieval), and calibration on more than one library.
