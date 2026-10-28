# RAG evaluation: which database holds the derived retrieval index, and do vectors help

Run 2026-10-28 on Node v24.18.0 (SQLite 3.51.2), 8 cores. Commands are in README.md. Raw numbers: report.json.

## Limits (read first)

- **One library of 40 sources, 26 queries written by an agent and not reviewed by the owner.** A difference of one or two queries is not evidence. Gold is the source, not the passage.
- **The corpus is the app's test library copy:** 26 sources with text (23 GROBID `grobid-tei@1`, 3 JATS because they have no GROBID asset), 5 with only an abstract, 9 with neither. 2481 chunks.
- **M01 and M02 cannot be found by any arm:** their gold sources (S-0003, S-0020) have no text and no abstract in the library. They stay in the denominators; the table also gives the 21 reachable positives.
- **20 of 24 positive queries are Spanish questions over mostly English papers** (12 `es`, T01, T02, E01, the 3 follow-ups and M01/M02; only Q13 to Q16 are English). This is the ADR-0029 use, but it is why lexical retrieval looks so weak here: the result says little about English-only queries (4 queries: see per-kind).
- **Timings come from a machine shared with other jobs** (load average was 3 to 7 on 8 cores while these ran). Latencies are comparable between databases (same conditions), not absolute.
- **10x and 100x sizes are synthetic:** the real vectors replicated with Gaussian noise (σ=0.005 per dimension, renormalised). They test scale, not retrieval quality. The 200 benchmark queries are real chunk vectors plus noise.
- L0 indexes the extracted blocks as production does; L1/L2/V/H index my chunks (≤1,200 characters, headings merged). Every arm returns 30 chunks per query; sources are the distinct sources of that list in order; MRR counts a source rank up to 10.

## Retrieval, whole set

| arm | what | top-1 | top-3 | top-5 | MRR | top-5 reachable (21) | MRR reachable |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **L0** | production `retrieve` (FTS5 over the extracted blocks) | 5 | 6 | 6 | 0.229 | 6 | 0.262 |
| **L1** | FTS5 over chunk text | 5 | 5 | 6 | 0.223 | 6 | 0.255 |
| **L2** | FTS5 over `title › section › text` | 4 | 6 | 6 | 0.208 | 6 | 0.238 |
| **V** | e5-small vectors of `passage: title › section › text` | 16 | 17 | 19 | 0.706 | 19 | 0.807 |
| **V-ctxless** | e5-small vectors of chunk text only | 17 | 19 | 20 | 0.764 | 20 | 0.873 |
| **V-minilm** | MiniLM-L12 multilingual vectors (with context) | 15 | 19 | 19 | 0.713 | 19 | 0.815 |
| **H** | RRF k=60 of L2 + V | 13 | 17 | 19 | 0.630 | 19 | 0.720 |
| **H-wV2** | weighted RRF, L2 weight 1, V weight 2 | 15 | 17 | 19 | 0.685 | 19 | 0.783 |
| **H-wL2** | weighted RRF, L2 weight 2, V weight 1 | 13 | 16 | 19 | 0.626 | 19 | 0.716 |
| **H-ctxless** | RRF of L1 + V-ctxless (no context on either side) | 16 | 19 | 20 | 0.743 | 20 | 0.849 |
| **H-minilm** | RRF of L2 + V-minilm | 14 | 19 | 19 | 0.692 | 19 | 0.791 |

Sources found out of 24 positive queries (the 2 no-evidence queries are in their own section).

## Retrieval per kind (top-5 found / n, MRR)

| arm | es (12) | en (4) | table (2) | formula (1) | followup (3) | abstract-only (2) |
| --- | --- | --- | --- | --- | --- | --- |
| **L0** | 1 / 0.08 | 3 / 0.75 | 1 / 0.25 | 0 / 0.00 | 1 / 0.33 | 0 / 0.00 |
| **L1** | 1 / 0.09 | 3 / 0.75 | 1 / 0.13 | 0 / 0.00 | 1 / 0.33 | 0 / 0.00 |
| **L2** | 1 / 0.04 | 3 / 0.75 | 1 / 0.25 | 0 / 0.00 | 1 / 0.33 | 0 / 0.00 |
| **V** | 11 / 0.81 | 3 / 0.75 | 2 / 1.00 | 0 / 0.00 | 3 / 0.75 | 0 / 0.00 |
| **V-ctxless** | 11 / 0.86 | 3 / 0.75 | 2 / 1.00 | 1 / 0.50 | 3 / 0.83 | 0 / 0.00 |
| **V-minilm** | 11 / 0.79 | 3 / 0.75 | 2 / 1.00 | 0 / 0.17 | 3 / 0.83 | 0 / 0.00 |
| **H** | 11 / 0.66 | 3 / 0.75 | 2 / 1.00 | 0 / 0.00 | 3 / 0.75 | 0 / 0.00 |
| **H-wV2** | 11 / 0.77 | 3 / 0.75 | 2 / 1.00 | 0 / 0.00 | 3 / 0.75 | 0 / 0.00 |
| **H-wL2** | 11 / 0.65 | 3 / 0.75 | 2 / 1.00 | 0 / 0.00 | 3 / 0.75 | 0 / 0.00 |
| **H-ctxless** | 11 / 0.82 | 3 / 0.75 | 2 / 1.00 | 1 / 0.50 | 3 / 0.83 | 0 / 0.00 |
| **H-minilm** | 11 / 0.75 | 3 / 0.75 | 2 / 1.00 | 0 / 0.17 | 3 / 0.83 | 0 / 0.00 |

### Expected block kind in the top 5 chunks (T01, T02: table; E01: formula)

| arm | T01 any / gold source | T02 any / gold source | E01 any / gold source |
| --- | --- | --- | --- |
| **L0** | yes / yes | no / no | no / no |
| **L1** | yes / yes | no / no | no / no |
| **L2** | no / no | no / no | no / no |
| **V** | yes / yes | yes / no | no / no |
| **V-ctxless** | yes / yes | yes / yes | yes / yes |
| **V-minilm** | yes / yes | yes / yes | no / no |
| **H** | no / no | yes / no | no / no |
| **H-wV2** | yes / yes | yes / no | no / no |
| **H-wL2** | no / no | yes / no | no / no |
| **H-ctxless** | yes / yes | yes / yes | yes / yes |
| **H-minilm** | yes / yes | yes / yes | no / no |

L0 works on the extractor's blocks, so a table or formula block appears as such there too.

## Context effect (the owner's idea: context, not tables or equations)

| comparison | difference (first minus second) | reading |
| --- | --- | --- |
| L2 against L1 (lexical, title › section added) | +0 top-5, -0.015 MRR | Adding context to the indexed text changes lexical retrieval by this much. |
| V against V-ctxless (vectors, context added) | -1 top-5, -0.057 MRR | Adding context to the embedded text. |
| H against H-ctxless | -1 top-5, -0.113 MRR | Both sides with context against neither. |

On this set the context did **not** help: lexical retrieval is limited by language (see next section), not by missing section words, and the vectors did as well or better without it. Evidence is weak (24 queries); it does not refute the idea for English questions, where lexical has only 4 queries to show it.

## Cross-language Spanish effect

| arm | es (12) top-5 | es MRR | en (4) top-5 | en MRR |
| --- | --- | --- | --- | --- |
| **L0** | 1 | 0.08 | 3 | 0.75 |
| **L1** | 1 | 0.09 | 3 | 0.75 |
| **L2** | 1 | 0.04 | 3 | 0.75 |
| **V** | 11 | 0.81 | 3 | 0.75 |
| **V-ctxless** | 11 | 0.86 | 3 | 0.75 |
| **V-minilm** | 11 | 0.79 | 3 | 0.75 |
| **H** | 11 | 0.66 | 3 | 0.75 |
| **H-wV2** | 11 | 0.77 | 3 | 0.75 |
| **H-wL2** | 11 | 0.65 | 3 | 0.75 |
| **H-ctxless** | 11 | 0.82 | 3 | 0.75 |
| **H-minilm** | 11 | 0.75 | 3 | 0.75 |

Spanish questions over English text: lexical (L0/L1/L2) finds 1 of 12; vectors find 11 of 12 (e5) and 11 of 12 (MiniLM). On the 4 English queries lexical and vectors find the same 3 of 4. Lexical retrieval cannot cross the language gap except through numbers and proper names.

## No evidence (N01, N02) and false 'no evidence' on positives

Rules (fixed before looking at the arms' scores):
- **Lexical signal:** evidence only if the top chunk contains at least 2 of the query's content terms and at least 40% of them.
- **Vector signal:** evidence only if the top-1 cosine is at least τ, with τ the lowest top-1 cosine over the 24 positives of the same arm. This favours the vectors (τ is fitted on the evaluation set): the question it answers is whether any threshold separates positives from negatives, and by what margin.
- **Hybrid arms:** no evidence only when both signals say none.

| arm | negatives declared none (of 2) | positives wrongly none (of 24) | wrongly none by kind | cosine: lowest positive / highest negative |
| --- | --- | --- | --- | --- |
| **L0** | 2 | 20 | es 12/12, table 2/2, formula 1/1, followup 3/3, abstract-only 2/2 | – |
| **L1** | 2 | 20 | es 12/12, table 2/2, formula 1/1, followup 3/3, abstract-only 2/2 | – |
| **L2** | 2 | 20 | es 12/12, table 2/2, formula 1/1, followup 3/3, abstract-only 2/2 | – |
| **V** | 1 | 0 | none | 0.7928 / 0.7929 |
| **V-ctxless** | 0 | 0 | none | 0.7851 / 0.8006 |
| **V-minilm** | 1 | 0 | none | 0.3780 / 0.4212 |
| **H** | 1 | 0 | none | 0.7928 / 0.7929 |
| **H-wV2** | 1 | 0 | none | 0.7928 / 0.7929 |
| **H-wL2** | 1 | 0 | none | 0.7928 / 0.7929 |
| **H-ctxless** | 0 | 0 | none | 0.7851 / 0.8006 |
| **H-minilm** | 1 | 0 | none | 0.3780 / 0.4212 |

Lexical arms answer "no evidence" for both negatives and also for 20 of 24 positives: their rule cannot tell a Spanish question over English text from an unanswerable one. Production `retrieve` itself returns `no_evidence` for 2 of 2 negatives (status, not the rule above). Vectors never say "none" for a positive, but with e5 the cosines of unanswerable and answerable queries overlap (see last column: a highest negative above or next to the lowest positive means no threshold separates them), so a vector arm needs a different no-evidence signal (for example requiring lexical agreement) before it can honour ADR-0007 decision 4.

## Models and embedding cost

| model | dim | chunks | seconds / chunk | minutes (total) | per query ms | text embedded |
| --- | --- | --- | --- | --- | --- | --- |
| Xenova/multilingual-e5-small q8 | 384 | 2481 | 0.179 | 7.4 | 45 | title › section › text |
| Xenova/multilingual-e5-small q8 | 384 | 2481 | 0.132 | 5.5 | 36 | text only |
| Xenova/paraphrase-multilingual-MiniLM-L12-v2 q8 | 384 | 2481 | 0.160 | 6.6 | 25 | title › section › text, truncated to 128 tokens |

The earlier spike measured 38 minutes for 3,462 chunks (0.67 s/chunk); here e5 took 7.4 minutes for 2481 chunks (batch 32, longest first, 8 cores, shared machine), so a library 100 times larger would need about 12.3 hours on CPU. MiniLM (truncating at 128 tokens, which is part of why it is cheaper) was only 11% faster per chunk on this shared machine and found 19 of 24 in the top 5 against 19 for e5 (MRR 0.713 against 0.706): on this set the two models are indistinguishable and the smaller one is no meaningful saving. **bge-m3 was not run:** a large model (about 570 million parameters), too slow on CPU for a disposable evaluation.

## Databases: operational measurements (same vectors, exact search)

### Real size (1x)

| store | vectors | build s | file MB | p50 ms | p95 ms | queries | top-10 overlap with reference | peak RSS MB | add 80 vectors ms | added visible |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **memory** | 2481 | 0.01 | 0.0 | 11.93 | 13.83 | 200 | (reference) | 76 | 9 | yes |
| **sqlite-blob** | 2481 | 0.15 | 5.0 | 42.74 | 63.61 | 200 | 1.000 | 89 | 12 | yes |
| **sqlite-vec** | 2481 | 0.19 | 4.6 | 10.51 | 11.59 | 200 | 0.993 | 74 | 26 | yes |
| **lancedb** | 2481 | 0.84 | 3.8 | 10.20 | 12.86 | 200 | 1.000 | 204 | 64 | yes |

### Synthetic 10x

| store | vectors | build s | file MB | p50 ms | p95 ms | queries | top-10 overlap with reference | peak RSS MB | add 80 vectors ms | added visible |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **memory** | 24810 | 0.08 | 0.0 | 122.40 | 138.28 | 200 | (reference) | 178 | 88 | yes |
| **sqlite-blob** | 24810 | 0.98 | 48.7 | 481.74 | 561.52 | 200 | 1.000 | 186 | 12 | yes |
| **sqlite-vec** | 24810 | 2.00 | 38.1 | 94.38 | 112.63 | 200 | 1.000 | 111 | 22 | yes |
| **lancedb** | 24810 | 5.89 | 36.7 | 39.84 | 63.24 | 200 | 1.000 | 962 | 32 | yes |

### Synthetic 100x

| store | vectors | build s | file MB | p50 ms | p95 ms | queries | top-10 overlap with reference | peak RSS MB | add 80 vectors ms | added visible |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **memory** | 248100 | 0.82 | 0.0 | 1236.79 | 1419.81 | 200 | (reference) | 1157 | 821 | yes |
| **sqlite-blob** | 248100 | 8.00 | 485.9 | 4983.40 | 5465.69 | 63 | 1.000 | 568 | 12 | yes |
| **sqlite-vec** | 248100 | 20.08 | 370.4 | 911.13 | 1041.48 | 200 | 0.999 | 438 | 22 | yes |
| **lancedb** | 248100 | 53.97 | 365.5 | 454.47 | 713.68 | 200 | 1.000 | 2386 | 37 | yes |

### Rebuild from the records (ADR-0018 decision 3), real size

| store | delete file and rebuild from the vectors file, s | answers after rebuild |
| --- | --- | --- |
| **sqlite-blob** | 0.20 | yes |
| **sqlite-vec** | 0.24 | yes |
| **lancedb** | 0.75 | yes |

The rebuild reads the persisted Float32 file and writes the database again; it excludes embedding (which is the cost in the table above). Peak RSS includes the node process baseline and the vectors held in memory by the benchmark.

### sqlite-vec holding FTS5 and vectors in one file

Built: yes, one file of 6.9 MB with a `vec0` table and an FTS5 table. FTS5 queries over it are identical to a separate in-memory FTS5 index on 26/26 queries.

### LanceDB with its own FTS

Works: build with FTS index 1.44 s, 5.0 MB; top-10 overlap with FTS5 (L2) 0.32 (Lance FTS uses its own tokenizer and ranking, so the lists differ from FTS5 by construction). It would be a second lexical engine next to production FTS5, not the same one, so the lexical arm L2 is not reproducible there.

### Platform binaries, install size, licence

| platform | sqlite-blob | sqlite-vec | lancedb |
| --- | --- | --- | --- |
| linux-x64 | built into node:sqlite | yes | yes |
| linux-arm64 | built into node:sqlite | yes | yes |
| darwin-x64 | built into node:sqlite | yes | **missing** |
| darwin-arm64 | built into node:sqlite | yes | yes |
| win32-x64 | built into node:sqlite | yes | yes |
| win32-arm64 | built into node:sqlite | **missing** | yes |

Read from the npm optionalDependencies of sqlite-vec@0.1.9 (sqlite-vec-linux-x64, sqlite-vec-darwin-x64, sqlite-vec-linux-arm64, sqlite-vec-windows-x64, sqlite-vec-darwin-arm64) and @lancedb/lancedb@0.40.0 (@lancedb/lancedb-darwin-arm64, @lancedb/lancedb-linux-x64-gnu, @lancedb/lancedb-linux-x64-musl, @lancedb/lancedb-win32-x64-msvc, @lancedb/lancedb-linux-arm64-gnu, @lancedb/lancedb-linux-arm64-musl, @lancedb/lancedb-win32-arm64-msvc). LanceDB has no macOS Intel binary; sqlite-vec has no Windows ARM binary and ships linux glibc only (no musl build). Whether the app ships on all six is not decided in the repository (ADR-0018 only names macOS Intel); the table assumes all six. sqlite-vec is a plain SQLite loadable extension (no Node ABI); LanceDB is an N-API module. Whether `node:sqlite` `loadExtension` works inside the Electron utility process was **not tested** here.

|  | licence | install on linux-x64 (package + binary [+ apache-arrow]) | largest platform package |
| --- | --- | --- | --- |
| node:sqlite BLOB | none to add (SQLite public domain) | 0 | – |
| sqlite-vec | MIT OR Apache | 0.2 MB | 0.3 MB |
| lancedb | Apache-2.0 (apache-arrow Apache-2.0) | 210.6 MB | 393.9 MB |

### When the extension or native module does not load

- **sqlite-vec:** `loadExtension` on a bad path throws `/nonexistent/vec0.so: cannot open shared object file: No such file or directory`; the same file then still answers FTS5 queries (yes) and only the vector table is unusable (yes, as expected). The lexical fallback of ADR-0018 decision 4 therefore needs no second store.
- **LanceDB:** with the import of `@lancedb/lancedb` made to fail by a resolve hook (a simulation of a missing platform package, not the real macOS Intel case): loaded = false, error `Cannot find module '@lancedb/lancedb-linux-x64-gnu' (simulated)`. FTS5 lives in a separate SQLite file, which is unaffected; the fallback works but only because the lexical index is a second, independent store.
- **sqlite-blob:** nothing can fail to load.

## DECISION (produced by the printed rules)

### Rule 1: vectors are adopted only if H beats L2 on top-5 and MRR by at least 2 queries or 0.05 MRR on the whole set
H against L2: top-5 19 against 6 (+13 queries, threshold 2); MRR 0.630 against 0.208 (+0.422, threshold 0.05).
**Result: vectors ADOPTED.**
What the rule does not say, from the same tables: V alone (top-5 19, MRR 0.706) and the best hybrid by top-5 (H-ctxless: 20, 0.743) are about as good as each other, and fusing with lexical **lowered** MRR against vectors alone (H 0.630, H-ctxless 0.743, V 0.706, V-ctxless 0.764) most likely because the lexical list holds almost no useful hits for Spanish queries and RRF still gives it equal weight (the weighted variant H-wV2 recovers part of the loss; the cause was not isolated further). The gain is the cross-language one (Spanish over English) and nothing else was shown; on the 4 English queries vectors add nothing over lexical.

### Rule 2: among databases that give the same results, choose by (a) no native binary missing on a supported platform, (b) one file holding FTS5 and vectors, (c) latency at the largest size, (d) install size
Databases giving the same results as the reference (top-10 overlap ≥ 0.99 at every size): sqlite-blob, sqlite-vec, lancedb. `memory` is the reference, not a database (nothing persisted), so it is not a candidate.

|  | (a) platforms missing, of 6 | (b) FTS5 + vectors in one file | (c) p50 ms at 100x (p95) | (d) install MB |
| --- | --- | --- | --- | --- |
| **sqlite-blob** | 0 | yes | 4983.4 (5465.7) | 0.0 |
| **sqlite-vec** | 1 (win32-arm64) | yes | 911.1 (1041.5) | 0.2 |
| **lancedb** | 1 (darwin-x64) | no | 454.5 (713.7) | 210.6 |

Applying the rules in order with all six platforms supported: (a) fewest supported platforms without a binary: sqlite-blob; (b) one file holds FTS5 and vectors: sqlite-blob; (c) lowest p50 at the largest size: sqlite-blob; (d) smallest install: sqlite-blob. **Winner: sqlite-blob.**
Sensitivity (my assumption, not a repository decision): if Windows ARM is not a supported platform, (a) fewest supported platforms without a binary: sqlite-blob, sqlite-vec; (b) one file holds FTS5 and vectors: sqlite-blob, sqlite-vec; (c) lowest p50 at the largest size: sqlite-vec; (d) smallest install: sqlite-vec. **Winner: sqlite-vec.**

### What the winner means in practice
Top-10 overlap is 1.000 everywhere except sqlite-vec at 1x (0.993) and 100x (0.999): a few ids differ, probably near-tied scores ordered differently in float32 (not investigated), still above the 0.99 bar.
Real size (2481 chunks) p50: sqlite-blob 42.7 ms, sqlite-vec 10.5 ms, lancedb 10.2 ms. At 100x (248100 chunks, about the scale of a library of 4000 sources): sqlite-blob 4983 ms, sqlite-vec 911 ms, lancedb 454 ms. All are exact scans, so results are identical; the choice is operational. A BLOB scan is acceptable at the current size and degrades linearly; sqlite-vec scales the same way but in native code. LanceDB is the fastest at 100x but its peak memory is 5.5 times that of sqlite-vec (2386 MB), its install is about 200 MB (835.9 MB more if its optional dependencies are installed, as npm does by default), FTS5 cannot live in its store, and it has no macOS Intel binary.
**Plain reading of the rule outcome:** the rules as written pick sqlite-blob because only it has a binary on every platform, so (a) decides before latency is looked at. That is a consequence of how (a) is weighted, not of speed: the BLOB scan is 4 times slower than sqlite-vec at the real size and 5 times slower at 100x. All three candidates are fast enough at the library's present size (about 2,500 chunks: tens of milliseconds). A design that keeps the vectors as BLOBs in the one SQLite file and uses `vec0` only when the extension loads would cover every platform and scale, but it was not built or measured here.
**Strength of the evidence:** the retrieval conclusion rests on 24 agent-written queries, 20 of them Spanish over English papers, with one embedding model per arm: treat it as direction, not proof. The database conclusion rests on exact-search timings on a shared machine and on the npm package metadata, and is more solid, except that the synthetic 10x and 100x collections only test scale. Nothing here tests an approximate index (HNSW/IVF), concurrent writers, or Electron's embedded SQLite.

# Follow-ups on the same data

No corpus re-embedding: the corpus vectors are the e5-small vectors above; only the new query texts were embedded (`node embed.mjs e5 --queries`). Same limits as above, and in addition: **the translations (`queries-en.json`) were written by the same agent that wrote the Spanish queries**, and the 16 extra queries (`queries-extra.json`: X01–X08 positives paraphrased from one chunk each, Y01–Y08 negatives) are **agent-written and unreviewed**; that the Y topics are absent from the library was not verified except through the retrieval results themselves.

| id | kind | English text |
| --- | --- | --- |
| X01 | positive (S-0001) | Why does the angle of attack drop near cut-out wind speed when the blades pitch out? |
| X02 | positive (S-0010) | Why does a low rotor-swept area give a higher collision probability for the northern gannet? |
| X03 | positive (S-0014) | How are the forces on the blade computed from the momentum change over a control volume? |
| X04 | positive (S-0018) | Which statistical technique replaces thousands of load-case simulations with a regression surrogate? |
| X05 | positive (S-0023) | What limit is set on the maximum surge displacement as a fraction of the water depth when optimising the floater? |
| X06 | positive (S-0028) | Which network backbone classified mooring damage better, a recurrent or a convolutional one? |
| X07 | positive (S-0035) | Into which domains is a floating turbine split for numerical modelling, and how coupled can they be? |
| X08 | positive (S-0039) | How is the total rain erosion damage decomposed into the effects of droplet size and blade position? |
| Y01 | negative, far-topic | treatment of type 2 diabetes |
| Y02 | negative, far-topic | history of the Roman Empire |
| Y03 | negative, far-topic | recipe for sourdough bread |
| Y04 | negative, far-topic | error correction in superconducting qubits |
| Y05 | negative, near-topic | onshore wind farm noise regulation |
| Y06 | negative, near-topic | cost of hydrogen electrolysers for green ammonia |
| Y07 | negative, near-topic | corrosion inspection of offshore oil and gas pipelines |
| Y08 | negative, near-topic | recycling of lithium-ion batteries from electric vehicles |

## Translated queries

Rules: the same 24 positive queries; the Spanish ones replaced by my English translation (the 4 English ones are unchanged, follow-ups are prefixed with their English context query); arms evaluated exactly as before (30 chunks per query, source rank, MRR up to rank 10). `-es` is the original Spanish run, `-en` the translated run.

| arm | top-1 | top-3 | top-5 | MRR |
| --- | --- | --- | --- | --- |
| **L1-es** | 5 | 5 | 6 | 0.223 |
| **L2-es** | 4 | 6 | 6 | 0.208 |
| **V-es** | 16 | 17 | 19 | 0.706 |
| **H-es** | 13 | 17 | 19 | 0.630 |
| **L1-en** | 12 | 17 | 20 | 0.626 |
| **L2-en** | 17 | 19 | 20 | 0.753 |
| **V-en** | 18 | 19 | 20 | 0.781 |
| **H-en** | 17 | 19 | 20 | 0.758 |

Per kind (top-5 found / n, MRR). In the English run the kind `es` means the 12 queries that were Spanish.

| arm | es (12) | en (4) | table (2) | formula (1) | followup (3) | abstract-only (2) |
| --- | --- | --- | --- | --- | --- | --- |
| **L1-es** | 1 / 0.09 | 3 / 0.75 | 1 / 0.13 | 0 / 0.00 | 1 / 0.33 | 0 / 0.00 |
| **L2-es** | 1 / 0.04 | 3 / 0.75 | 1 / 0.25 | 0 / 0.00 | 1 / 0.33 | 0 / 0.00 |
| **V-es** | 11 / 0.81 | 3 / 0.75 | 2 / 1.00 | 0 / 0.00 | 3 / 0.75 | 0 / 0.00 |
| **H-es** | 11 / 0.66 | 3 / 0.75 | 2 / 1.00 | 0 / 0.00 | 3 / 0.75 | 0 / 0.00 |
| **L1-en** | 12 / 0.75 | 3 / 0.75 | 2 / 0.67 | 0 / 0.00 | 3 / 0.58 | 0 / 0.00 |
| **L2-en** | 12 / 0.90 | 3 / 0.75 | 2 / 0.67 | 0 / 0.00 | 3 / 1.00 | 0 / 0.00 |
| **V-en** | 12 / 0.90 | 3 / 0.75 | 2 / 1.00 | 0 / 0.00 | 3 / 1.00 | 0 / 0.00 |
| **H-en** | 12 / 0.89 | 3 / 0.75 | 2 / 0.75 | 0 / 0.00 | 3 / 1.00 | 0 / 0.00 |

Reading: with the query translated, lexical L2 finds 20 of 24 in the top 5 (was 6) and MRR 0.753 (was 0.208). Vectors on the Spanish queries found 19 (MRR 0.706). So a translation by the calling agent **recovers all of the vectors' gain** (108% of the top-5 gain, 109% of the MRR gain) **without vectors**: L2-en is even 1 query and 0.047 MRR above V on the Spanish text, a difference too small to mean anything. With English queries, vectors (V-en: 20, MRR 0.781) and the hybrid (H-en: 20, 0.758) find the same number as L2-en in the top 5 and are 0.028 MRR above it: one query of difference is not evidence. Queries missed in the top 5 (English run): L1-en: Q14, E01, M01, M02; L2-en: Q14, E01, M01, M02; V-en: Q14, E01, M01, M02; H-en: Q14, E01, M01, M02.
Caveat: translating the queries myself, after having written them, is the best case for the translation route; a model that has to translate on its own, with terminology it has not seen, would do worse. In the English run L2 has the same top-5 count as L1 (20 and 20) but MRR 0.127 higher (in the Spanish run L2 was below L1: 0.208 against 0.223), so adding title and section to the lexical text may help ranking once the language matches (one set of 24, weak).

## No-evidence signals

Signals (all computed from the top of the e5 ranking, the lexical L2 index and a fixed null sample; none uses labels except the threshold search):
- `cosine`: top-1 cosine (the signal that failed above).
- `margin-mean10`: top-1 cosine minus the mean of the top-10 cosines. `margin-10th`: top-1 minus the 10th cosine.
- `term-share-top5`: share of the query's content terms (the production stop-word list) that occur in the text of the vector top-5 chunks (with title and section). This is the lexical support of (b); it needs the query and corpus in one language, which is why it is also run on the English translations.
- `z-null`: z-score of the top-1 cosine against the cosines of the same query with 50 random corpus chunks (a per-corpus null distribution, seeded).
- `combo`: mean of the percentile ranks of `z-null` and `term-share-top5` within the evaluated queries (unsupervised: no labels).
- `lexical-top1`: share of query terms in the top-1 chunk of L2 (the lexical rule used earlier, as a baseline).

Positives are the queries whose gold source has text (the reachable ones: M01, M02 and one more whose gold has no text are excluded, they are not 'answerable from this library'). **Original** population: the 21 reachable positives against **N01 and N02 only: two negatives cannot establish a threshold or a meaningful AUC**. **Extended** population: plus X01–X08 (8 positives) and Y01–Y08 (8 negatives), all agent-written. AUC is the probability that a random positive scores above a random negative (0.5 = no signal). The best rule is the threshold with the fewest errors on the same data, so it is optimistic; `LOO` is the number of errors when each query's threshold is fitted on the others. False reject = answerable query declared no-evidence; false accept = unanswerable query given evidence.

### AUC

| signal | es-original (21 pos / 2 neg) | es-extended (29 pos / 10 neg) | en-original (21 pos / 2 neg) | en-extended (29 pos / 10 neg) |
| --- | --- | --- | --- | --- |
| **cosine** | 0.98 | 0.91 | 1.00 | 0.98 |
| **margin-mean10** | 0.57 | 0.57 | 0.90 | 0.72 |
| **margin-10th** | 0.60 | 0.60 | 0.93 | 0.74 |
| **term-share-top5** | 0.69 | 0.62 | 1.00 | 0.98 |
| **z-null** | 0.52 | 0.60 | 1.00 | 0.72 |
| **combo** | 0.61 | 0.62 | 1.00 | 0.92 |
| **lexical-top1** | 0.69 | 0.60 | 0.98 | 0.96 |

### Best threshold rule on the extended population (false reject / false accept; LOO errors)

| signal | language | threshold | false reject | false accept | errors | LOO errors | positives range | negatives range |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **cosine** | es | 0.791 | 0 / 29 | 5 / 10 | 5 | 8 | 0.791 … 0.936 | 0.770 … 0.828 |
| **margin-mean10** | es | 0.002 | 0 / 29 | 9 / 10 | 9 | 11 | 0.003 … 0.020 | 0.001 … 0.014 |
| **margin-10th** | es | 0.007 | 0 / 29 | 8 / 10 | 8 | 11 | 0.007 … 0.027 | 0.001 … 0.020 |
| **term-share-top5** | es | -0.000 | 0 / 29 | 10 / 10 | 10 | 10 | 0.000 … 1.000 | 0.000 … 0.250 |
| **z-null** | es | 2.661 | 0 / 29 | 10 / 10 | 10 | 12 | 2.661 … 5.013 | 2.714 … 4.600 |
| **combo** | es | 0.372 | 0 / 29 | 10 / 10 | 10 | 12 | 0.372 … 0.962 | 0.385 … 0.846 |
| **lexical-top1** | es | -0.000 | 0 / 29 | 10 / 10 | 10 | 10 | 0.000 … 1.000 | 0.000 … 0.250 |
| **cosine** | en | 0.851 | 1 / 29 | 1 / 10 | 2 | 4 | 0.833 … 0.939 | 0.795 … 0.860 |
| **margin-mean10** | en | 0.004 | 0 / 29 | 9 / 10 | 9 | 14 | 0.004 … 0.022 | 0.004 … 0.016 |
| **margin-10th** | en | 0.007 | 0 / 29 | 9 / 10 | 9 | 10 | 0.008 … 0.033 | 0.007 … 0.021 |
| **term-share-top5** | en | 0.292 | 0 / 29 | 3 / 10 | 3 | 4 | 0.333 … 1.000 | 0.000 … 0.600 |
| **z-null** | en | 2.667 | 0 / 29 | 9 / 10 | 9 | 11 | 2.750 … 5.535 | 2.585 … 4.204 |
| **combo** | en | 0.436 | 5 / 29 | 0 / 10 | 5 | 10 | 0.141 … 1.000 | 0.103 … 0.410 |
| **lexical-top1** | en | 0.417 | 1 / 29 | 2 / 10 | 3 | 4 | 0.286 … 1.000 | 0.000 … 0.600 |

### Reading
- **Spanish queries (the real use):** the best signal on the extended population is `cosine` with AUC 0.91; its best rule still makes 0 false rejects and 5 false accepts (8 errors with leave-one-out). The lexical-support signals fall to about 0.6, because a Spanish query shares almost no terms with English chunks. None of the signals is good enough to gate answers on Spanish queries over this corpus: even the best rule lets half of the unanswerable queries through.
- **English queries:** the best is `cosine` with AUC 0.98 (best rule 1 false rejects, 1 false accepts, 4 LOO errors). `term-share-top5` separates positives from negatives (AUC 0.98) and `cosine` alone is no longer useless (0.98), so the overlap of positive and negative cosines seen earlier is mostly the cross-language case; on English text the e5 cosine ranks answerable above unanswerable queries almost perfectly (ranges overlap only slightly: positives 0.833 to 0.939, negatives 0.795 to 0.860).
- The margins and the z-score against random chunks are weak (AUC mostly 0.5 to 0.75). A likely reason, not tested: they describe the query's own geometry (spread of its neighbours, distance from random text) and not whether the corpus holds an answer. Combining a vector score with lexical support (`combo`) did not beat its best part.
- **Strength of evidence:** 10 negatives, written by one agent, on a corpus of 40 sources; two of the 10 are on the original population only. The thresholds are not transferable to another library or model. A threshold on `cosine` or `term-share-top5` is a hint to show 'weak evidence', not a gate.

## Hybrid weights

Methods (chunk level, L2 as the lexical list, e5 vectors; top-100 lists; 30 chunks returned):
- `V`: vectors alone. `RRF V1` is H above; `RRF V2`, `RRF V3`: RRF k=60 with vector weight 2 and 3.
- `vector-first +b`: only the vector top-30 is ranked; a chunk that is also in the lexical top-30 gets +b added to its cosine (b = 0.02 or 0.05; e5 cosines in a top-30 span about 0.05).
- `convex λ`: λ·minmax(cosine) + (1−λ)·minmax(BM25), each normalised over its own top-100 list, a chunk missing from a list scores 0 there (λ = 0.5, 0.7, 0.9).
The settings were chosen before the run and not tuned. Columns give top-5 found / MRR; (+x −y) = queries whose source rank is strictly better / worse than V alone.


| method | es-original24 (24) | en-original24 (24) | es-extra8 (8) | en-extra8 (8) |
| --- | --- | --- | --- | --- |
| **V** | 19 / 0.706 | 20 / 0.781 | 6 / 0.608 | 7 / 0.833 |
| **RRF V1 (=H)** | 19 / 0.630 (+0 −3) | 20 / 0.758 (+2 −3) | 6 / 0.545 (+0 −1) | 8 / 0.938 (+2 −0) |
| **RRF V2** | 19 / 0.685 (+0 −1) | 20 / 0.789 (+3 −1) | 6 / 0.608 (+0 −0) | 8 / 0.917 (+2 −0) |
| **RRF V3** | 19 / 0.685 (+0 −1) | 20 / 0.796 (+3 −1) | 6 / 0.608 (+0 −0) | 8 / 0.917 (+2 −0) |
| **vector-first +0.02** | 19 / 0.685 (+0 −1) | 20 / 0.813 (+2 −1) | 6 / 0.608 (+0 −0) | 8 / 0.854 (+1 −0) |
| **vector-first +0.05** | 19 / 0.652 (+0 −2) | 20 / 0.813 (+2 −1) | 6 / 0.608 (+0 −0) | 8 / 0.854 (+1 −0) |
| **convex 0.5** | 19 / 0.685 (+0 −1) | 20 / 0.779 (+2 −2) | 6 / 0.545 (+0 −1) | 8 / 1.000 (+2 −0) |
| **convex 0.7** | 19 / 0.685 (+0 −1) | 20 / 0.789 (+3 −1) | 6 / 0.608 (+0 −0) | 8 / 0.938 (+2 −0) |
| **convex 0.9** | 19 / 0.706 (+0 −0) | 20 / 0.792 (+2 −0) | 6 / 0.608 (+0 −0) | 8 / 0.854 (+1 −0) |

Rule: a method *beats V alone* in a language when, on both the 24 original positives and the 8 new ones, its top-5 is not lower and its MRR is higher; it is *supported* only if on each of the two sets it improves at least 2 more queries than it worsens (anything less is within the noise of this data).

- **Spanish queries:** beats V alone on both sets: none. Supported by the 2-query rule: none.
- **English queries:** beats V alone on both sets: RRF V2, RRF V3, vector-first +0.02, vector-first +0.05, convex 0.7, convex 0.9. Supported by the 2-query rule: RRF V2, RRF V3, convex 0.7.

Reading: on Spanish queries no hybrid beats vectors alone on both sets (RRF at equal weight finds the same 19 in the top 5 as V but is 0.076 MRR lower; weights of 2 or 3, vector-first and convex at 0.7 recover part of the loss and convex 0.9 all of it, but none adds anything). On English queries the hybrids move MRR up (original: V 0.781, best hybrid 0.813; the 8 new queries: V 7 of 8, hybrids 8 of 8), by one or two queries at a time. **That is not evidence** with 24 and 8 queries written by one agent; it is a hint that lexical support helps when the query is in the corpus language (English here) and does not hurt at vector weight 2 or more; on Spanish queries the same weights are neutral to slightly worse than V alone.

## Follow-up verdicts (printed)

1. **Translation:** a query translated by the caller recovers all of the vectors' gain with lexical retrieval only (L2-en 20/24 and MRR 0.753 against V on the Spanish text 19/24 and 0.706); on English queries vectors find no more queries in the top 5 than L2 (MRR 0.781 against 0.753). Best case: author-written translations of author-written queries.
2. **No-evidence:** on Spanish queries over this English corpus no signal gates reliably (best AUC 0.91 for `cosine`, 5 false accepts of 10 negatives at its best threshold). On English queries `cosine` reaches AUC 0.98 with 1 false reject and 1 false accept at its best threshold (4 errors of 39 with leave-one-out); `term-share-top5` is close. Thresholds were fitted on the same 40 agent-written queries.
3. **Hybrid weights:** on Spanish queries no variant beats vectors alone on both sets. On English queries RRF V2, RRF V3, convex 0.7 pass the 2-query bar on both sets (a low bar: 2 of 24 and 2 of 8 queries); every other difference is one query or less. Verdict: vectors alone are as good as any hybrid tried on Spanish queries, and a vector-weighted hybrid is a possible small gain on English queries, not shown.

