# rag-eval: which database holds the derived retrieval index, and do vectors help

Disposable evaluation for ADR-0018 / ADR-0029 decision 7. The result and the decision rules are in `report.md` (numbers in `report.json`). Plain Node ESM, no build step. Corpus: the app's test-library copy at `/tmp/rag-ws/test` (never `~/gs-demo`).

## Run

```sh
npm install                              # transformers 4.3.1, lancedb 0.40.0, sqlite-vec 0.1.9
ln -s ../rag-spike/private/models/Xenova/multilingual-e5-small private/models/Xenova/   # reuse the cached e5 model
node chunks.mjs                          # data/chunks.json, data/sources.json (GROBID blocks, abstracts for sources without text)
node embed.mjs e5                        # embed ONCE, ~8 min on 8 cores; also: e5nc (no context), minilm. Resumable.
node eval.mjs                            # all arms on the 26 queries -> data/eval.json
node bench-stores.mjs                    # the four stores on the same vectors, 1x/10x/100x -> data/bench.json (~35 min)
node embed.mjs e5 --queries              # follow-ups: embeds ONLY the English and extra query texts (new files; the corpus is not re-embedded)
node eval.mjs                            # (again) also writes data/followup.json: translated queries, no-evidence signals, hybrid weights
node report.mjs                          # report.md + report.json
node --test                              # chunker and RRF tests
```

`packages/library/dist` and `packages/harness/dist` must be built. `data/` and `private/` are gitignored (they hold paper text and vectors).

## Files

- `chunks.mjs`: chunker (one chunk per block, ≤1,200 characters on sentence boundaries, headings merged), corpus loader, model list.
- `embed.mjs`: batch embedding to a Float32 file shared by every store; refuses to overwrite an existing vectors file without `--force`. `fusion.mjs`: RRF, the FTS5 arms, the 26 queries and their loaders.
- `signals.mjs`: AUC, best threshold, leave-one-out, min-max, z-score, convex fusion, vector-first fusion (tested in `signals.test.mjs`).
- `queries-en.json`: English translations of the 26 queries (same agent as the Spanish ones). `queries-extra.json`: 8 positive and 8 negative agent-written queries in Spanish and English.
- `eval.mjs`: retrieval arms and metrics. `stores/`: memory (reference), sqlite-blob, sqlite-vec, lancedb, all exact search.
- `bench-stores.mjs`: build, size, latency, memory, add-one-paper, rebuild, fallback, npm platform and size metadata.

Deliberately not included: bge-m3 (too slow on CPU), approximate indexes, Electron's SQLite. `package-lock.json` is not kept.
