# RAG spike (ADR-0018): lexical against vectors on the owner's real PDFs

Disposable. Run with `node run.mjs` after `npm install` here (not a workspace member) and the PDF text in `private/txt` (`pdftotext` of the owner's 52 PDFs; gitignored with the model cache and the LanceDB files). Raw output: `results.json` (contains the queries and file names only).

**Corpus:** 52 PDFs, 3,462 chunks of about 900 characters, the same chunks for every arm. **Queries:** 29 in `queries.json`, with paper-level gold: 21 paraphrases, 4 Spanish queries over English papers, 4 exact-term controls.

**Arms:** L0 = the library's production `retrieve` (all terms must match); L1 = BM25 over an OR of the content terms (same FTS5, stop words removed); V = `Xenova/multilingual-e5-small` (MIT, q8, 384 dims) in LanceDB 0.40.0, cosine; H = RRF of L1 and V.

## Result (sources found in the top 5 / mean reciprocal rank)

| | L0 production | L1 BM25-OR | V vectors | H fusion |
| --- | --- | --- | --- | --- |
| all (29) | 4 / 0.14 | 24 / 0.61 | 20 / 0.54 | **25** / 0.63 |
| paraphrase (21) | 0 / 0 | 18 / 0.57 | 14 / 0.50 | 18 / 0.63 |
| Spanish→English (4) | 0 / 0 | 2 / 0.41 | **3 / 0.66** | 3 / 0.46 |
| exact terms (4) | 4 / 1.0 | 4 / 1.0 | 3 / 0.63 | 4 / 0.80 |

L0 returned nothing for 25 of 29 queries.

## What it shows
1. **The largest failure is in the lexical code, not the lack of vectors.** Production `retrieve` requires every query term to appear in one block, so any natural-language question gets `no_evidence`. Relaxing that (OR with BM25 ranking) takes top-5 from 4/29 to 24/29 with no new dependency.
2. **Vectors add little on top of a fixed lexical search here.** H finds one more query in the top 5 than L1 (25 against 24); the vectors rescue P05 and X03 (a Spanish query) and not P02, P13 or X04. MRR moves from 0.607 to 0.627.
3. **Vectors help across languages and hurt on exact terms.** V is best on the four Spanish queries (n=4, too few to be sure) and misses "73.7 million elements" entirely.
4. **Cost is not small.** Embedding 3,462 chunks took 38.5 minutes on 8 CPU cores (q8, batch 32); the LanceDB index is 5.3 MB. A library of thousands of PDFs would need hours on CPU or a GPU.

## Limits (read before using the numbers)
- The queries and gold were written by one agent after reading the abstracts, and not yet reviewed by the owner. Paraphrases written after reading a paper favour whichever arm is closer to that wording.
- Gold is the paper, not the passage; a hit in the right paper may be the wrong passage.
- Chunks come from `pdftotext`, not the library's GROBID blocks; two-column layout noise affects every arm equally but is not the production path.
- 29 queries and one model. A difference of one or two queries is not evidence.
- Three of the 52 PDFs are versions of the same study; either counted as gold where it matters.

## After #192 (production `retrieve` changed to ranked any-term)
`LEXICAL_ONLY=1 node run.mjs` (writes `results-lexical.json`): production `retrieve` now finds the right source in the top 5 for **23 of 29** queries (was 4) and returns nothing for none (was 25). The BM25-OR arm of the spike gets 24. Production keeps its own stop-word list and quoting, hence the one-query difference.
