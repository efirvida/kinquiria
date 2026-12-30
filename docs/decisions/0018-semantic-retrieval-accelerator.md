# ADR-0018 — Semantic retrieval as a derived accelerator, gated by a measured lexical failure

**Date:** 2026-10-25
**Status:** Accepted (2026-11-24, the maintainer approved the audit). History: Proposed, amended 2026-10-28 (the gate is met for cross-language queries; vectors become an optional accelerator in one SQLite file; LanceDB is not chosen).
**Implementation (rewritten 2026-11-24 to match the code):** vectors are built and used. `packages/library/src/retrieval-vectors.ts` (vector store in the retrieval index), `embedding.ts` (embedding contract), `language.ts` (language per source), `retrieval-index.ts` (fusion; per-model no-answer floor), and `packages/workbench-server/src/embedding-tasks.ts` (embedding as a task). Lexical retrieval stays the fallback (`retrieve.ts`, ADR-0007). The result of the spike of 2026-10-25 is below. (Replaces "no embeddings".)
**Supersedes:** —
**Related:** [ADR-0007](0007-grounded-retrieval.md) (contract, trigger, one derived index); [ADR-0013](0013-desktop-workbench.md) decision 17; [ADR-0002](0002-recoverable-portable-ledger.md)

## Context

ADR-0007 fixed the retrieval contract and made lexical search (SQLite FTS5) the first signal. It allows embeddings only when a recorded case shows lexical retrieval missing evidence that is present in the corpus, and it asks that an engine choice rest on a measurement on a real library plus a rebuild-from-records test. The maintainer now wants LanceDB as the vector store.

Checked on 2026-10-25: `@lancedb/lancedb` 0.40.0 and `apache-arrow` are Apache-2.0. Not checked or known to be limiting: there are no macOS Intel binaries; the licence and size of the embedding model are the real open question; behaviour with a library of thousands of sources is unmeasured.

## Decision

1. **The gate stays.** Embeddings are built only after a spike records at least one set of real queries on which lexical retrieval misses evidence present in the corpus. If the spike finds no such case, this ADR is closed as "not needed yet" and nothing is built.
2. **The spike comes first and is disposable.** It uses the maintainer's real library (not synthetic fixtures), and measures, on the same labelled queries, FTS5 alone against FTS5 plus vectors fused by RRF: recall at k, the misses each one has alone, indexing time, index size, and a full rebuild from the records.
3. **The vector index is derived and discardable.** One index behind `retrieve` (ADR-0007, "one derived index"). Deleting it and rebuilding from the records must give a working system. The records stay the only truth.
4. **Lexical remains the fallback.** If the vector index is missing, stale, built with another model, or the native binary is unavailable (for example macOS Intel), `retrieve` answers lexically and sets `degraded` with the reason. It never fails closed on the absence of vectors.
5. **Embeddings go inside the existing tools.** They are added inside `library_retrieve` and `workspace_search` (ADR-0013 decision 17), so the orchestrator and code sessions get them with no change of contract. `no_evidence` and `degraded` keep their meaning.
6. **The embedding model is chosen on licence first.** Candidate models are compared on licence, size, languages (the maintainer's corpus mixes Spanish and English), and whether they run locally. Results from different models are declared non-comparable (ADR-0007 decision 5): a model change marks the index stale.
7. **LanceDB is a candidate, not a decision.** The spike also tries the alternative already named in ADR-0007 (`sqlite-vec` in the existing SQLite file), because one file is simpler to keep consistent. The choice follows the measurement.

## Spike result (2026-10-25, first run)

29 queries over the maintainer's 52 PDFs (3,462 chunks). Sources found in the top 5: production lexical 4, BM25 with OR of the terms 24, vectors 20, fusion 25.

- The recorded failure is mostly the lexical retriever itself: it required every query term in one block, so it returned nothing for 25 of 29 queries. Fixed without embeddings in #192: production `retrieve` now ranks by any content term and finds 23 of 29 in the top 5.
- On top of a fixed lexical search, vectors added one query in five of the misses and helped the four Spanish-to-English queries; they missed an exact-term query. Cost: 38 minutes of CPU to embed 3,462 chunks.
- The gate of decision 1 is therefore **met only weakly**: for cross-language and some paraphrase queries, not for the general case. The queries were written with a model and not reviewed by a person, and n is small.

Proposed next steps, in order: (a) a separate task to change production `retrieve` to a ranked OR with stop words, measured on these queries; (b) the maintainer reviews or replaces the queries; (c) re-run the vectors against the fixed lexical search, with a GPU or a smaller corpus, only if cross-language retrieval matters to the maintainer.

## Decision update (2026-10-28)

Measured on the app's own `test` library (40 sources, 2,481 chunks from the GROBID text, 26 queries written with a model plus 16 extra, none reviewed by the maintainer; one library, so a direction, not proof):

- **The gate of decision 1 is met, for cross-language queries only.** Sources found in the top 5 of 24 answerable queries: production lexical 6, vectors (`Xenova/multilingual-e5-small`, MIT, 384 dimensions, q8) 19. 20 of the 24 queries are Spanish over English papers: lexical finds 1 of 12 Spanish queries, vectors 11 of 12; on the English queries both find 3 of 4.
- **A translation by the calling agent recovers the whole gain without vectors:** lexical on the English-translated queries finds 20 of 24 (MRR 0.753), vectors on the same queries 20 of 24 (0.781). The translations were written by the same model that wrote the queries, so this is the best case.
- **Fusion does not beat vectors alone** on Spanish queries (RRF k=60 lowers MRR from 0.706 to 0.630); weighted and score-convex variants only tie. Adding `title › section` to the indexed or embedded text did not help (+0 queries). MiniLM-multilingual equals e5-small (11% faster per chunk); bge-m3 was not run (too slow on CPU).
- **Databases (exact search, identical results, top-10 overlap 1.000 to 0.993):** `sqlite-vec` p50 10.5 ms at the real size and 911 ms at 100 times, 0.2 MB install, one file with FTS5 and vectors, prebuilt for every platform except win32-arm64; LanceDB 10.2 ms and 454 ms but 5.5 times the memory, 210 MB install, no macOS Intel, and a second store; vectors as BLOB with a JS scan 43 ms and 4,983 ms, no binary at all.

Decisions (they refine decisions 3, 4, 6 and 7):

8. **The derived index is one SQLite file** (`node:sqlite`): an FTS5 table and a vectors table in BLOB form. When the `sqlite-vec` extension loads, a `vec0` table built from those BLOBs accelerates the scan; if it does not load, the JS scan over the BLOBs answers (slower, same results) and FTS5 still answers without vectors. Both vector paths are covered by tests. LanceDB is rejected: no measured quality advantage, a second store, 5.5 times the memory, a missing platform.
9. **Embeddings are an optional processor, not a requirement.** The model (MIT, about 118 MB) is provisioned on demand with consent, as ADR-0032 plugins are. Without it, retrieval answers lexically and reports `degraded: no vector index` (decision 4 stands). The embedding runtime (`onnxruntime-node` carries a native addon) is a provisioning detail of that processor.
10. **Cross-language is served in two ways that compose:** the retrieval tools take several query formulations at once (the question as asked and its translation or paraphrase, written by the calling agent) and merge them; and, when the vector processor is installed, vectors are used alongside, with vector-first ranking and lexical rescue rather than equal-weight RRF.
11. **No-evidence is a calibrated signal, and the policy is asymmetric: a weak hit for the agent to judge is better than denying evidence that exists.** Measured end to end on the tool path (42 queries): a cosine floor of 0.851, fitted on English queries, rejected 15 of 29 answerable queries when the question was Spanish. The floor of `Xenova/multilingual-e5-small` is therefore 0.78 (just under the lowest answerable cosine without lexical support, 0.7875): zero false rejects in both vector modes, at the price of 10 of 10 false accepts (the lowest unanswerable cosine is 0.795), so the floor only stops text with no relation at all. Between the floor and 0.851 the answer is `ok` with `weak: true`. The `weak` flag is the real safeguard: with the calling agent's translation it marks 1 of 29 answerable top hits and 7 of the 10 unanswerable ones that have hits; with the Spanish question alone it marks 20 of 29, which is honest, since the words do not cross languages. Cosine separates answerable from unanswerable queries well on English (AUC 0.98) and poorly on Spanish (0.91, 5 of 10 negatives accepted at the best threshold). Thresholds were fitted on the same queries and are optimistic; an unknown embedding model has no floor, so vectors alone never yield `no_evidence` and results carry `weak: true`.
12. **The index knows the language of each source, and the agent is told (2026-10-28, maintainer request: the researcher writes in their own language and the agent adapts to the library).** Each source's language is detected locally from its extracted text (`franc-min`, trigrams, no model and no network; ISO 639-1 codes, `und` when the text is too short) and stored in the index (schema 2; older files rebuild). Every retrieval answer carries `libraryLanguages` (and `languages` across libraries), so the agent formulates `queries` in the languages the library holds and may narrow with `languages`. The question as asked still goes in `query`. The declared `language` of a record is not used: it is often absent and can disagree with the text.
13. **The vectors are filled by the app, not by hand (2026-10-28).** `@huggingface/transformers` is a dependency of the harness (16 MB, plus `onnxruntime-node` at 69 to 134 MB per platform that is actually used). The model is downloaded only on an explicit consent (`settings.index.model.download` with `consent: true`, or the provisioning script); once it is installed the server embeds libraries whose vectors are behind in a serialised background task (`embedding`, resumable, cancellable, progress in `tasks.list`), after a quiet delay and again after imports. Measured live on the 40-source test library (2,351 chunks): 707 s on this machine in batches of 16, one task at a time, with retrieval answering meanwhile (partial vectors degrade, never fail). In the real Electron app the utility process loaded the model and embedded a library to `ready`.

## Decision update (2026-12-26): measured from the PDF to the passage

The maintainer asked for a reliable base for scientific documents, and to compare what already exists before writing more. The bench: 50 open papers of QASPER, their PDFs, and 260 questions that readers wrote about them, with the paragraphs that answer. A question is found when one of the first five passages, looked for in its paper, says at least 60 % of a paragraph that answers.

| Step | Found among the first five |
| --- | --- |
| Before: `pdfjs-text@2`, `multilingual-e5-small` | 44 % |
| The columns of the page read in order (`pdfjs-text@3`, [ADR-0006](0006-structural-locators.md)) | 57 % |
| The same, without the lists of references, and with the words beside the meaning | 62 % |
| The same with `embeddinggemma-300m` | 75 % |

Models on those PDFs, with the search of the application. Speed: passages a second on an old laptop with no graphics card.

| Model | Found | Speed | Download | Licence |
| --- | --- | --- | --- | --- |
| EmbeddingGemma 300m, q4 | 75 % | 3 | 218 MB | Gemma Terms of Use |
| EmbeddingGemma 2, q4 | 68 % | 2 | 174 MB | Apache 2.0 |
| Multilingual E5 small | 62 % | 17 | 118 MB | MIT |
| Bekko a25m | 54 % | 16 | 199 MB | MIT |

With 260 questions, a difference of less than about six points says little. The questions were looked for in one paper because many of them ("what data do they use?") do not say which paper they are about.

14. **The person chooses the model** (maintainer, the same day): those worth it are listed with the best first, how each did in this test, its size and its licence (`embedding-models.ts`). One is kept at a time. The first is EmbeddingGemma 300m; its terms are Google's own and not a free licence, so they are named before the download. This changes decisions 6 and 9.
15. **Meaning first, with the words beside it, and nothing hidden.** Passages near in meaning and those with the words of the question are one list, by their cosine and up to 0.05 more for their place by words. Before, a passage that only the words found was dropped when there were vectors. The words are compared by their stem, without accents, and also in the name of the section.
16. **The list of references is not searched.** It is kept to be read; its titles have the words of every question of the field and answer none.
17. **An index that another program is writing is waited for,** never deleted. This changes decision 3, which rebuilt a locked file and lost its vectors.
18. **No evidence, with the new model:** the lowest similarity of a question that a paper answers was 0.301; of 15 questions of other fields the median was 0.20 and the highest 0.355. The floor is 0.30, and a passage under 0.40 is weak. With the model before, both kinds of question had the same values.

19. **A text that an older reader stored is read again** with today's reader when the index is brought up to date. Nothing is written in the library: a passage names its reader and its place, and both can be made again from the original. The stored text stays for the answers that quote it.
20. **A gap comes before an inference** (maintainer, 2026-12-27). For a scientific statement, when the passages do not support a part of the question, the agent says which part; looks at what the library's own sources cite about it (`cited-works.ts`: the lists of references that decision 16 leaves out of the search); searches the literature; proposes the works that would fill the gap (`discover_propose`: a card under the answer with each work, the reason and whether its abstract or only its title was read), which only the person adds; and only then infers, and says so. A search that finds nothing firm gives these steps with its answer (`next`). General knowledge, such as arithmetic, needs none of this.
21. **What only the marks say is written** (2026-12-27). An exponent is `10^−12`, `m^0.648` in the text of a PDF (`pdfjs-text@4`), of the XML of a publisher and of a page; before, `10^7` was read as 107. The XML of publishers (`jats-text@2`, `elsevier-xml@2`, one reader: `article-text.ts`) also gives its tables by rows and cells, the captions, the formulas and the list of references, which were all left out; a page gives its tables by rows and cells, and GROBID its references, so decision 20 has where to look in them. On nine papers of physiology the PDF reader lost no character and gave a fifth to a third fewer loose fragments; on the bench of decision 14, with the same model (e5), the passage was among the first five for 65 % of the questions, against 62 %.
22. **Every part of a table says which table it is** (2026-12-27). A table of an article in XML or HTML is one block, and most are longer than a passage. Its later parts had numbers and no names: neither a search for the words of the caption found them, nor could the agent say what a column was. A table is now cut only after a row, and each later part carries the caption and the names of the columns (`tableHead`), which are searched, embedded and given with it but are not part of its text, so its place in the source and its quotes stay exact (`chunks@4`; the index is made again by itself).
23. **No second model orders the passages again** (2026-12-27). Two small ones were measured on the bench of decision 14, with the text of the present reader and `embeddinggemma-300m`, over the first 15 passages of each of 260 questions. The passage was among the first five for 76.2 % of them with the search alone; with `mmarco-mMiniLMv2-L12-H384-v1` joined to it, 74.2 %, at 2.2 s a question; with `mxbai-rerank-xsmall-v1`, 76.9 %, at 3.1 s. The last gains two questions of 260, which is no more than chance, and each search would wait for it. A larger one was not measured: it would be slower still on a computer with no graphics card.
24. **Libraries that are searched in different ways are joined by rank** (2026-12-27). A score by meaning is between 0.3 and 0.9 and one by words about 0.02, so a library whose passages were not prepared yet was always after all of another that was, whatever it said. When the ways differ, the best passage of each comes first; when they are the same, the score decides as before. The agent gets a passage that two libraries hold once, with its reference in the other, so that it does not take the place of another.
22. **The agent is given whole passages, and the best of them whatever their source** (2026-12-27). A passage was cut at 400 characters around the first word of the question, which is not where its answer is; now it comes whole, and only what a person is shown is cut, at the part nearest to what the answer says. No more than three passages of one source were given: a paper that answers has many passages near the question, and the one that says it was often its fourth. Now an answer has fifteen passages: the ten best, and five kept for sources that have fewer than two. With 18 questions about ten papers, written before any result was seen, the passage that answers was given for 17 (16 asked in Spanish) against 12, with as many sources as before. A second model that orders the passages again was not added: the agent reads all of them, and it would cost about two seconds and 120 MB.

Seen and not taken: Docling and GROBID as the reader (one or two points better than ours, for a server or a gigabyte of programs; GROBID stays an option), a graphics card through WebGPU (slower on the integrated one tried), Harrier 270m, gte-multilingual (measured on clean text only: 62 % and 72 % against 84 % of the first).

## Evidence from a real agent (2026-10-28)

`claude-haiku-5-5` through `pi-claude`, 7 scenarios x 3 repetitions over the test library with the real tools, the persisted index and the real embedder (heuristic checks on the trace, one library, one model, scenarios written with a model of the same family): with `library_retrieve` activated in a priming turn the agent called it in 24 of 24 turns, passed an English formulation in `queries` in 21 of 21 Spanish turns, cited a correct source in 18 of 18 positive turns, never cited a source it had not retrieved, and said "not found" in 6 of 6 negative runs. Asked a bare question it called it in 0 of 24 turns while the tool was lazily exposed, and said once that the library had no sources on rain erosion although S-0039 covers it; with the tool active from the start (see ADR-0026) it calls it in 16 of 24 turns and cites a correct source in 9 of 18. The remaining misses are questions the agent judged answerable from memory (control strategies, noise regulation). A wording change in the shared retrieval advice ("call library_retrieve before answering from memory") did not change the 16 of 24 and was reverted.

## Rejected alternatives

- **Build LanceDB now, measure later.** Rejected: ADR-0007 requires a recorded failure first; building ahead of it adds a native dependency and a second store for an unobserved need.
- **A server vector database (for example pgvector).** Rejected for now: gives up "portable and no server" and is not evaluated.
- **Hosted embedding APIs.** Rejected as the default: sends the maintainer's library text to a third party. Possible later as an explicit, per-project opt-in.

## Consequences

### Positive
- No dependency is added until a failure is shown.
- The spike also yields the first labelled retrieval queries, which are useful for any later change.

### Negative
- Delays the feature the maintainer asked for by one spike.
- The labelled queries need the maintainer's judgement about what evidence "should" have been found.

## Reconsideration triggers

- The spike shows no lexical miss: close without building.
- The library grows to where FTS5 latency is not acceptable (ADR-0007 trigger).
- A model with an acceptable licence is not found: stay lexical.

## Compliance

Complies with ADR-0007 (contract, trigger, derived index, degraded flag), the rule that the index is not the truth (ADR-0002) and ADR-0001 (retrieval is not support).

## Evidence (2026-12-29): the same question in three languages, by three models

Four questions over the library of the demonstration (52 sources), each in English, Spanish and Chinese and in a new conversation, with Haiku 5.5, Sonnet 5.6 and Opus 5.6: 36 answers. Three have a known passage and one asks for what no source has. Read by the author, not by an independent judge.

- **All 36 looked in the library before they answered,** and answered in the language of the question.
- **The 27 with a known passage cite its source and page in every language,** and no language found less than another. They say when a figure is a quotation of another work, and which sources have no text to look in.
- **The nine about what is not there say so,** give the nearest value as what it is (reptiles, not crocodiles), and the larger two models offer articles found outside, kept apart from the library.
- **One fault, and it was ours:** the sign "≈" was stored as "<", so Haiku said "fewer than 34" where the paper says "about 34". Corrected in the reader (ADR-0006, amendment of this date).

## Corrections (2026-12-10)

Found by the audit of this date against the code and the later records. The text above is kept as history.

- The heading "Decision (proposed)" is renamed "Decision": the record is accepted.
- "The maintainer now wants LanceDB" and decision 7's "LanceDB is a candidate": LanceDB was rejected in decision 8; `sqlite-vec` is used.
- The spike's "met only weakly" is superseded by decision 11 (met for cross-language queries).
- ADR-0021 decision 6 still gates any wider use of vectors (see that record's amendment of this date).

## Note 2026-12-30: formulas are indexed as they are read, not as LaTeX

A displayed formula of an article in XML or HTML is a chunk of its own, written on one line with its structure (`σ = K/r^2`). It is not turned into LaTeX for the index: a person and the agent search with the names and the letters of a formula, which this form has as they are printed, and LaTeX would put commands (`\frac`, `\mathrm`) between them. A formula that comes in LaTeX stays in LaTeX. A PDF does not say the structure of its formulas, so there only their characters are found; the person can have one read into LaTeX when they need it.
