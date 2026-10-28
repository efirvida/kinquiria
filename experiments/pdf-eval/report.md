# PDF processors compared per purpose

Generated 2026-10-28T10:28:54.775Z by `node report.mjs` from `cache/`.

## Limits (read first)

- **Few papers.** Papers per engine: poppler 24, pdf-oxide 24, pdfjs 24, liteparse 24, pdf-inspector 24, ensemble 24, ensemble-pure 24, unpdf 24, grobid 23, docling 4. A comparison only uses papers every compared engine has: "All engines" = 4 papers; "Engines with at least 80% of the largest paper set" = 23 papers. Small n: differences of a few points are noise.
- **Proxies, not gold.** Nothing was labelled by hand. The baseline is `poppler` text: expected tables, figures and equations are counted from it (`Table N` / `Fig. N` at line start, `(N)` at line end, distinct numbers), so a caption mentioned at a line start counts and a numbered chapter repeated in a long document is under-counted. Recall is capped at 100% (min(detected, expected)), so extra detections do not raise it: detected totals are shown beside it. Heading agreement between engines is agreement, not accuracy.
- **The baseline covers itself.** poppler text is the coverage reference, so its coverage is 100% by construction and it is excluded from every "best" rule on coverage. Coverage is a share of distinct words (length >= 4, lower-cased, line-end hyphens joined); it also penalises an engine for dropping running headers or the reference list on purpose, hence the second row without the reference list.
- **Same machine, timings are indicative.** Timings were taken while other jobs ran on the same machine. Docling seconds come from earlier CPU runs of `docling-run.sh`, GROBID seconds are not known (stored TEI), pdf_oxide runs in-process as WASM, poppler as child processes; peak memory is the process peak (cumulative over a run) and is not comparable with child processes or Docling.
- **Papers missing per engine** (not run, or no stored output): grobid: S-0002; docling: 20 papers.
- **What each adapter detects at all** (any detection in the cache): pdf-oxide tables/figures; pdfjs text only; liteparse tables/figures; pdf-inspector tables/figures; ensemble tables/figures; ensemble-pure tables/figures; unpdf text only; grobid tables/figures/formulas; docling tables/figures/formulas. An engine that detects none of a kind scores 0 there because the processor, or the wrapper over it, offers none, not because it failed.
- **Caption-proximity recall for tables** (expected `Table N` captions located as the start of a pdfjs block, within 1.5 text lines of a detected table region on the same page) guards the count-only recall. Table regions per engine (with region / detected): poppler 0/0; pdf-oxide 83/83; pdfjs 0/0; liteparse 217/217; pdf-inspector 111/173; ensemble 217/217; ensemble-pure 83/83; unpdf 0/0; grobid 89/89; docling 40/40. **n/a** for engines without table regions (poppler, pdfjs, unpdf); pdf-inspector has regions on only part of its tables, so its figure is a lower bound. Line height is the paper's median pdfjs block height under 20 pt, an approximation.
- **The ensemble is the bundled low-fidelity reader**, a fusion of liteparse, pdfjs, pdf-inspector, pdf-oxide (see "Does the fusion beat its members?"); grobid and docling are on-demand high-fidelity plugins and appear only as comparison columns.
- **pdf-inspector page classification:** 24 papers TextBased; pages needing OCR: 0.
- **Adapter choices matter.** pdf_oxide blocks come from its markdown (regions by aligning text to its spans); a block keeps only its first region; pdf-inspector regions are likewise aligned from its positioned items; pdfjs and unpdf are this harness's own heuristics over plain pdf.js text (unpdf has no boxes at all); liteparse uses its own layout blocks and boxes; Docling reads exported JSON; GROBID reads the library's stored TEI through `grobidTeiText`, and its figure and table counts come from the TEI itself (so figures without a caption count, unlike the library's blocks).

## Scope: All engines (4 papers)

Engines: poppler, pdf-oxide, pdfjs, liteparse, pdf-inspector, ensemble, ensemble-pure, unpdf, grobid, docling. Papers: S-0012, S-0014, S-0028, S-0035.

### Text coverage

|  | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) | docling (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline words found, all text | 100% (reference) | 95.1% | 95.9% | 95.2% | 95.1% | 95.9% | 95.9% | 95.7% | 71.7% | 96.5% |
| Baseline words found, without the reference list | 100% (reference) | 94.1% | 95.1% | 94.1% | 94.1% | 95.1% | 95.1% | 94.9% | 85.9% | 95.6% |
| Word volume vs baseline | 100.0% | 96.9% | 100.8% | 93.2% | 101.5% | 100.8% | 100.8% | 100.9% | 77.3% | 103.7% |
| Duplicated blocks (share of characters) | 1.7% | 1.1% | 1.2% | 0.1% | 1.2% | 1.2% | 1.2% | 1.2% | 1.6% | 1.7% |
| Repeated 8-grams (share) | 2.2% | 1.6% | 3.2% | 1.1% | 3.9% | 3.2% | 3.2% | 6.1% | 6.5% | 5.9% |

### Tables

|  | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) | docling (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Expected (distinct `Table N` captions in baseline) | 37 | 37 | 37 | 37 | 37 | 37 | 37 | 37 | 37 | 37 |
| Detected | 0 | 15 | 0 | 36 | 23 | 36 | 15 | 0 | 32 | 40 |
| Recall = min(detected, expected) / expected (`low`: fewer than a third of the expected tables detected) | 0.0% **low** | 40.5% | 0.0% **low** | 91.9% | 56.8% | 91.9% | 40.5% | 0.0% **low** | 83.8% | 97.3% |
| Detected beyond expected, per paper (false-positive proxy) | 0 | 0 | 0 | 2 | 2 | 2 | 0 | 0 | 1 | 4 |
| Detected tables with rows >= 2 and cols >= 2 | n/a | 100.0% | n/a | 97.2% | 100.0% | 97.2% | 100.0% | n/a | 87.5% | 100.0% |
| Cell structure present | no tables | yes (15/15 tables) | no tables | yes (36/36 tables) | yes (23/23 tables) | yes (36/36 tables) | yes (15/15 tables) | no tables | yes (32/32 tables) | yes (40/40 tables) |
| Region present | no tables | yes (15/15) | no tables | yes (36/36) | yes (19/23) | yes (36/36) | yes (15/15) | no tables | yes (32/32) | yes (40/40) |
| Caption-proximity recall: expected `Table N` captions within 1.5 lines of a detected table region, same page (n/a: no table regions) | n/a (no table regions) | 2.8% (1/36) | n/a (no table regions) | 66.7% (24/36) | 36.1% (13/36) | 66.7% (24/36) | 2.8% (1/36) | n/a (no table regions) | 80.6% (29/36) | 86.1% (31/36) |

### Figures

|  | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) | docling (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Expected (distinct `Fig. N` captions in baseline) | 57 | 57 | 57 | 57 | 57 | 57 | 57 | 57 | 57 | 57 |
| Detected | 0 | 125 | 0 | 14 | 125 | 62 | 62 | 0 | 80 | 80 |
| Recall = min(detected, expected) / expected | 0.0% | 100.0% | 0.0% | 22.8% | 100.0% | 91.2% | 91.2% | 0.0% | 100.0% | 100.0% |
| Detected beyond expected, per paper (false-positive proxy) | 0 | 68 | 0 | 1 | 68 | 10 | 10 | 0 | 23 | 23 |
| Caption-proximity recall: expected `Fig. N` captions within 1.5 lines of a detected figure/image region, same page (n/a: no regions) | n/a (no figure regions) | 89.3% (50/56) | n/a (no figure regions) | 19.6% (11/56) | 89.3% (50/56) | 89.3% (50/56) | 89.3% (50/56) | n/a (no figure regions) | 96.4% (54/56) | 67.9% (38/56) |
| Region present | no figures | yes (125/125) | no figures | yes (14/14) | yes (125/125) | yes (62/62) | yes (62/62) | no figures | yes (80/80) | yes (80/80) |

### Formulas

|  | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) | docling (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Numbered equations `(N)` at line end in baseline | 58 | 58 | 58 | 58 | 58 | 58 | 58 | 58 | 58 | 58 |
| Formulas detected | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 100 | 61 |
| Formulas with non-empty text | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 100 | 61 |
| min(non-empty, numbered) / numbered | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 100.0% | 98.3% |

### Sections

|  | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) | docling (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Headings | 0 | 34 | 113 | 59 | 135 | 37 | 113 | 142 | 146 | 122 |
| Numbered headings (`1.`, `1.1.`, `2.3.1.`) | 0 | 18 | 88 | 32 | 89 | 19 | 88 | 142 | 125 | 98 |
| Numbered headings in strictly increasing order | 0 | 18 | 81 | 32 | 79 | 19 | 81 | 71 | 103 | 95 |
| Share in increasing order | n/a | 100.0% | 92.0% | 100.0% | 88.8% | 100.0% | 92.0% | 50.0% | 82.4% | 96.9% |

Heading-text agreement (mean Jaccard of normalised heading text per paper; agreement, not accuracy):

|  | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble | ensemble-pure | unpdf | grobid | docling |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| pdf-oxide | - | 18.8% | 14.2% | 20.7% | 16.9% | 18.8% | 14.0% | 18.3% | 22.2% |
| pdfjs | 18.8% | - | 13.4% | 42.9% | 16.8% | 100.0% | 45.3% | 47.6% | 47.7% |
| liteparse | 14.2% | 13.4% | - | 22.8% | 67.8% | 13.4% | 14.4% | 18.1% | 25.5% |
| pdf-inspector | 20.7% | 42.9% | 22.8% | - | 20.5% | 42.9% | 47.0% | 56.5% | 52.8% |
| ensemble | 16.9% | 16.8% | 67.8% | 20.5% | - | 16.8% | 13.7% | 15.0% | 25.2% |
| ensemble-pure | 18.8% | 100.0% | 13.4% | 42.9% | 16.8% | - | 45.3% | 47.6% | 47.7% |
| unpdf | 14.0% | 45.3% | 14.4% | 47.0% | 13.7% | 45.3% | - | 69.4% | 58.6% |
| grobid | 18.3% | 47.6% | 18.1% | 56.5% | 15.0% | 47.6% | 69.4% | - | 68.8% |
| docling | 22.2% | 47.7% | 25.5% | 52.8% | 25.2% | 47.7% | 58.6% | 68.8% | - |

### Regions

|  | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) | docling (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Blocks with a region | 100.0% | 70.7% | 100.0% | 100.0% | 94.1% | 100.0% | 100.0% | 0.0% | 99.5% | 100.0% |
| Blocks with a region inside the page (2 pt tolerance), of all blocks | 98.5% | 70.7% | 96.4% | 100.0% | 91.1% | 96.4% | 96.4% | 0.0% | 97.6% | 100.0% |

### References

|  | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) | docling (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| References read | not evaluated | not evaluated | not evaluated | not evaluated | not evaluated | not evaluated | not evaluated | not evaluated | 379 | not evaluated |
| With DOI | not evaluated | not evaluated | not evaluated | not evaluated | not evaluated | not evaluated | not evaluated | not evaluated | 255 (67.3%) | not evaluated |

### Retrieval

Index over the 4 papers of this scope, 26 queries of `experiments/rag-spike/queries-library.json`; 18 queries skipped because their gold sources are outside the scope; 6 positive and 2 negative queries used. Gold is a source id; a query counts when any gold source is among the first N distinct sources.

|  | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) | docling (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Found in top 1 | 2/6 | 2/6 | 1/6 | 1/6 | 1/6 | 1/6 | 1/6 | 2/6 | 2/6 | 2/6 |
| Found in top 3 | 2/6 | 2/6 | 2/6 | 2/6 | 2/6 | 2/6 | 2/6 | 2/6 | 2/6 | 2/6 |
| Found in top 5 | 2/6 | 2/6 | 2/6 | 2/6 | 2/6 | 2/6 | 2/6 | 2/6 | 2/6 | 2/6 |
| no_evidence on negatives | 1/2 | 1/2 | 1/2 | 1/2 | 1/2 | 1/2 | 1/2 | 1/2 | 2/2 | 1/2 |

### Cost

|  | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) | docling (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Seconds per paper, median | 0.69 | 3.37 | 0.87 | 0.68 | 1.33 | 7.16 | 4.80 | 1.07 | n/a | 341.35 |
| Seconds, total | 3.2 (4 papers) | 14.8 (4 papers) | 5.0 (4 papers) | 2.8 (4 papers) | 5.9 (4 papers) | 28.6 (4 papers) | 19.9 (4 papers) | 4.7 (4 papers) | n/a | 1395.8 (4 papers) |
| Peak memory of the process (MB) | 202 | 669 | 421 | 280 | 309 | 669 | 669 | 364 | 111 | 65 |

_Timings were taken while other jobs ran on the same machine._

### What each engine is best at

Rule: for each purpose the engine with the highest value of the named metric (lowest for cost); ties are listed, never broken; no value, no entry. Derived from the tables above, not a verdict: see the limits.

| Purpose | Rule | Best |
| --- | --- | --- |
| Text coverage | highest share of baseline words found, without the reference list (baseline excluded) | docling |
| Tables | highest table recall | docling |
| Figures | highest figure recall | pdf-oxide, pdf-inspector, grobid, docling (tie) |
| Formulas | highest min(non-empty formulas, numbered equations) / numbered equations | grobid |
| Sections | most numbered headings in strictly increasing order | grobid |
| Regions | highest share of blocks with an inside-page region | liteparse, docling (tie) |
| References | most references read (engines that fill them) | grobid (only engine with a value) |
| Retrieval | most queries found in the top 5 | poppler (baseline), pdf-oxide, pdfjs, liteparse, pdf-inspector, ensemble, ensemble-pure, unpdf, grobid, docling (tie) |
| Cost | lowest median seconds per paper (engines with a timing) | liteparse |

### Per paper: coverage without the reference list, tables detected / expected

| paper | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) | docling (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| S-0012 | ref, 0/12 | 99.2%, 2/12 | 95.3%, 0/12 | 94.9%, 13/12 | 99.4%, 3/12 | 95.3%, 13/12 | 95.3%, 2/12 | 94.4%, 0/12 | 78.9%, 11/12 | 99.6%, 11/12 |
| S-0014 | ref, 0/1 | 95.3%, 0/1 | 98.4%, 0/1 | 98.8%, 2/1 | 94.2%, 3/1 | 98.4%, 2/1 | 98.4%, 0/1 | 98.8%, 0/1 | 89.7%, 1/1 | 98.4%, 4/1 |
| S-0028 | ref, 0/15 | 98.7%, 11/15 | 99.9%, 0/15 | 99.6%, 12/15 | 98.7%, 11/15 | 99.9%, 12/15 | 99.9%, 11/15 | 99.9%, 0/15 | 93.4%, 16/15 | 99.9%, 16/15 |
| S-0035 | ref, 0/9 | 83.3%, 2/9 | 87.0%, 0/9 | 83.1%, 9/9 | 84.2%, 6/9 | 87.0%, 9/9 | 87.0%, 2/9 | 86.3%, 0/9 | 81.5%, 4/9 | 84.6%, 9/9 |

## Scope: Engines with at least 80% of the largest paper set (23 papers)

Engines: poppler, pdf-oxide, pdfjs, liteparse, pdf-inspector, ensemble, ensemble-pure, unpdf, grobid. Papers: S-0001, S-0004, S-0005, S-0007, S-0008, S-0009, S-0010, S-0011, S-0012, S-0014, S-0018, S-0019, S-0022, S-0023, S-0024, S-0026, S-0028, S-0029, S-0030, S-0035, S-0036, S-0037, S-0040.

### Text coverage

|  | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline words found, all text | 100% (reference) | 98.0% | 98.8% | 97.9% | 96.9% | 98.8% | 98.8% | 98.7% | 75.6% |
| Baseline words found, without the reference list | 100% (reference) | 97.9% | 98.6% | 97.9% | 96.6% | 98.6% | 98.6% | 98.6% | 88.4% |
| Word volume vs baseline | 99.6% | 100.0% | 100.0% | 94.2% | 98.4% | 100.0% | 100.0% | 100.3% | 78.2% |
| Duplicated blocks (share of characters) | 3.2% | 2.6% | 3.0% | 0.1% | 3.0% | 3.0% | 3.0% | 0.3% | 0.3% |
| Repeated 8-grams (share) | 3.5% | 2.9% | 3.5% | 1.3% | 3.9% | 3.5% | 3.5% | 4.3% | 3.1% |

### Tables

|  | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Expected (distinct `Table N` captions in baseline) | 110 | 110 | 110 | 110 | 110 | 110 | 110 | 110 | 110 |
| Detected | 0 | 64 | 0 | 160 | 125 | 160 | 64 | 0 | 89 |
| Recall = min(detected, expected) / expected (`low`: fewer than a third of the expected tables detected) | 0.0% **low** | 48.2% | 0.0% **low** | 95.5% | 80.9% | 95.5% | 48.2% | 0.0% **low** | 80.0% |
| Detected beyond expected, per paper (false-positive proxy) | 0 | 11 | 0 | 55 | 36 | 55 | 11 | 0 | 1 |
| Detected tables with rows >= 2 and cols >= 2 | n/a | 100.0% | n/a | 96.9% | 100.0% | 96.9% | 100.0% | n/a | 88.8% |
| Cell structure present | no tables | yes (64/64 tables) | no tables | yes (160/160 tables) | yes (125/125 tables) | yes (160/160 tables) | yes (64/64 tables) | no tables | yes (89/89 tables) |
| Region present | no tables | yes (64/64) | no tables | yes (160/160) | yes (72/125) | yes (160/160) | yes (64/64) | no tables | yes (89/89) |
| Caption-proximity recall: expected `Table N` captions within 1.5 lines of a detected table region, same page (n/a: no table regions) | n/a (no table regions) | 4.6% (5/109) | n/a (no table regions) | 60.6% (66/109) | 40.4% (44/109) | 60.6% (66/109) | 4.6% (5/109) | n/a (no table regions) | 79.8% (87/109) |

### Figures

|  | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Expected (distinct `Fig. N` captions in baseline) | 267 | 267 | 267 | 267 | 267 | 267 | 267 | 267 | 267 |
| Detected | 0 | 496 | 0 | 112 | 494 | 198 | 199 | 0 | 343 |
| Recall = min(detected, expected) / expected | 0.0% | 83.9% | 0.0% | 37.8% | 83.1% | 64.0% | 64.4% | 0.0% | 97.0% |
| Detected beyond expected, per paper (false-positive proxy) | 0 | 272 | 0 | 11 | 272 | 27 | 27 | 0 | 84 |
| Caption-proximity recall: expected `Fig. N` captions within 1.5 lines of a detected figure/image region, same page (n/a: no regions) | n/a (no figure regions) | 61.3% (160/261) | n/a (no figure regions) | 33.0% (86/261) | 61.3% (160/261) | 61.3% (160/261) | 61.3% (160/261) | n/a (no figure regions) | 92.7% (242/261) |
| Region present | no figures | yes (496/496) | no figures | yes (112/112) | yes (494/494) | yes (198/198) | yes (199/199) | no figures | yes (343/343) |

### Formulas

|  | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Numbered equations `(N)` at line end in baseline | 213 | 213 | 213 | 213 | 213 | 213 | 213 | 213 | 213 |
| Formulas detected | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 324 |
| Formulas with non-empty text | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 324 |
| min(non-empty, numbered) / numbered | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 97.7% |

### Sections

|  | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Headings | 0 | 89 | 419 | 308 | 442 | 232 | 419 | 451 | 396 |
| Numbered headings (`1.`, `1.1.`, `2.3.1.`) | 0 | 20 | 318 | 121 | 264 | 102 | 318 | 451 | 343 |
| Numbered headings in strictly increasing order | 0 | 18 | 262 | 121 | 204 | 102 | 262 | 191 | 321 |
| Share in increasing order | n/a | 90.0% | 82.4% | 100.0% | 77.3% | 100.0% | 82.4% | 42.4% | 93.6% |

Heading-text agreement (mean Jaccard of normalised heading text per paper; agreement, not accuracy):

|  | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble | ensemble-pure | unpdf | grobid |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| pdf-oxide | - | 8.6% | 9.6% | 9.2% | 10.2% | 8.6% | 2.6% | 5.6% |
| pdfjs | 8.6% | - | 21.6% | 46.7% | 23.8% | 100.0% | 53.8% | 53.7% |
| liteparse | 9.6% | 21.6% | - | 27.4% | 78.8% | 21.6% | 18.7% | 20.8% |
| pdf-inspector | 9.2% | 46.7% | 27.4% | - | 27.2% | 46.7% | 43.3% | 47.0% |
| ensemble | 10.2% | 23.8% | 78.8% | 27.2% | - | 23.8% | 19.4% | 21.7% |
| ensemble-pure | 8.6% | 100.0% | 21.6% | 46.7% | 23.8% | - | 53.8% | 53.7% |
| unpdf | 2.6% | 53.8% | 18.7% | 43.3% | 19.4% | 53.8% | - | 68.7% |
| grobid | 5.6% | 53.7% | 20.8% | 47.0% | 21.7% | 53.7% | 68.7% | - |

### Regions

|  | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Blocks with a region | 100.0% | 68.2% | 100.0% | 100.0% | 86.2% | 100.0% | 100.0% | 0.0% | 99.0% |
| Blocks with a region inside the page (2 pt tolerance), of all blocks | 99.7% | 68.2% | 99.2% | 100.0% | 85.3% | 99.2% | 99.2% | 0.0% | 98.4% |

### References

|  | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| References read | not evaluated | not evaluated | not evaluated | not evaluated | not evaluated | not evaluated | not evaluated | not evaluated | 905 |
| With DOI | not evaluated | not evaluated | not evaluated | not evaluated | not evaluated | not evaluated | not evaluated | not evaluated | 518 (57.2%) |

### Retrieval

Index over the 23 papers of this scope, 26 queries of `experiments/rag-spike/queries-library.json`; 4 queries skipped because their gold sources are outside the scope; 20 positive and 2 negative queries used. Gold is a source id; a query counts when any gold source is among the first N distinct sources.

|  | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Found in top 1 | 5/20 | 5/20 | 5/20 | 5/20 | 4/20 | 5/20 | 5/20 | 7/20 | 5/20 |
| Found in top 3 | 6/20 | 6/20 | 6/20 | 6/20 | 6/20 | 6/20 | 6/20 | 7/20 | 6/20 |
| Found in top 5 | 7/20 | 7/20 | 7/20 | 7/20 | 8/20 | 7/20 | 7/20 | 7/20 | 6/20 |
| no_evidence on negatives | 1/2 | 1/2 | 1/2 | 1/2 | 1/2 | 1/2 | 1/2 | 1/2 | 2/2 |

### Cost

|  | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Seconds per paper, median | 0.58 | 2.37 | 0.79 | 0.42 | 1.04 | 5.02 | 3.71 | 0.75 | n/a |
| Seconds, total | 16.6 (23 papers) | 64.6 (23 papers) | 23.5 (23 papers) | 12.5 (23 papers) | 37.4 (23 papers) | 138.1 (23 papers) | 88.1 (23 papers) | 22.7 (23 papers) | n/a |
| Peak memory of the process (MB) | 225 | 682 | 421 | 295 | 419 | 682 | 682 | 364 | 111 |

_Timings were taken while other jobs ran on the same machine._

### What each engine is best at

Rule: for each purpose the engine with the highest value of the named metric (lowest for cost); ties are listed, never broken; no value, no entry. Derived from the tables above, not a verdict: see the limits.

| Purpose | Rule | Best |
| --- | --- | --- |
| Text coverage | highest share of baseline words found, without the reference list (baseline excluded) | pdfjs, ensemble, ensemble-pure (tie) |
| Tables | highest table recall | liteparse, ensemble (tie) |
| Figures | highest figure recall | grobid |
| Formulas | highest min(non-empty formulas, numbered equations) / numbered equations | grobid |
| Sections | most numbered headings in strictly increasing order | grobid |
| Regions | highest share of blocks with an inside-page region | liteparse |
| References | most references read (engines that fill them) | grobid (only engine with a value) |
| Retrieval | most queries found in the top 5 | pdf-inspector |
| Cost | lowest median seconds per paper (engines with a timing) | liteparse |

### Per paper: coverage without the reference list, tables detected / expected

| paper | poppler (baseline) | pdf-oxide | pdfjs | liteparse | pdf-inspector | ensemble (bundled composite, 4 members) | ensemble-pure (pure JS/WASM composite, pdfjs + pdf-oxide) | unpdf | grobid (reference, not a member) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| S-0001 | ref, 0/1 | 99.2%, 6/1 | 99.5%, 0/1 | 98.9%, 4/1 | 99.3%, 11/1 | 99.5%, 4/1 | 99.5%, 6/1 | 99.9%, 0/1 | 92.0%, 1/1 |
| S-0004 | ref, 0/1 | 98.9%, 0/1 | 99.9%, 0/1 | 97.1%, 2/1 | 99.1%, 5/1 | 99.9%, 2/1 | 99.9%, 0/1 | 99.9%, 0/1 | 89.3%, 1/1 |
| S-0005 | ref, 0/1 | 98.7%, 4/1 | 99.6%, 0/1 | 98.1%, 1/1 | 98.2%, 2/1 | 99.6%, 1/1 | 99.6%, 4/1 | 99.4%, 0/1 | 85.2%, 0/1 |
| S-0007 | ref, 0/6 | 98.9%, 5/6 | 99.1%, 0/6 | 98.9%, 14/6 | 98.8%, 9/6 | 99.1%, 14/6 | 99.1%, 5/6 | 98.9%, 0/6 | 90.2%, 5/6 |
| S-0008 | ref, 0/5 | 98.2%, 4/5 | 99.0%, 0/5 | 97.9%, 7/5 | 97.5%, 5/5 | 99.0%, 7/5 | 99.0%, 4/5 | 99.2%, 0/5 | 87.7%, 4/5 |
| S-0009 | ref, 0/1 | 99.5%, 0/1 | 99.5%, 0/1 | 98.8%, 0/1 | 99.3%, 1/1 | 99.5%, 0/1 | 99.5%, 0/1 | 99.7%, 0/1 | 85.5%, 1/1 |
| S-0010 | ref, 0/2 | 99.1%, 1/2 | 99.7%, 0/2 | 99.5%, 11/2 | 99.3%, 5/2 | 99.7%, 11/2 | 99.7%, 1/2 | 99.8%, 0/2 | 91.9%, 2/2 |
| S-0011 | ref, 0/1 | 98.8%, 3/1 | 98.8%, 0/1 | 98.1%, 4/1 | 98.7%, 4/1 | 98.8%, 4/1 | 98.8%, 3/1 | 99.1%, 0/1 | 88.1%, 1/1 |
| S-0012 | ref, 0/12 | 99.2%, 2/12 | 95.3%, 0/12 | 94.9%, 13/12 | 99.4%, 3/12 | 95.3%, 13/12 | 95.3%, 2/12 | 94.4%, 0/12 | 78.9%, 11/12 |
| S-0014 | ref, 0/1 | 95.3%, 0/1 | 98.4%, 0/1 | 98.8%, 2/1 | 94.2%, 3/1 | 98.4%, 2/1 | 98.4%, 0/1 | 98.8%, 0/1 | 89.7%, 1/1 |
| S-0018 | ref, 0/10 | 97.1%, 3/10 | 99.4%, 0/10 | 97.5%, 12/10 | 91.4%, 11/10 | 99.4%, 12/10 | 99.4%, 3/10 | 99.6%, 0/10 | 76.0%, 10/10 |
| S-0019 | ref, 0/3 | 99.3%, 1/3 | 99.3%, 0/3 | 98.1%, 3/3 | 87.2%, 3/3 | 99.3%, 3/3 | 99.3%, 1/3 | 94.8%, 0/3 | 89.5%, 0/3 |
| S-0022 | ref, 0/4 | 97.8%, 4/4 | 98.9%, 0/4 | 99.0%, 4/4 | 97.8%, 4/4 | 98.9%, 4/4 | 98.9%, 4/4 | 99.8%, 0/4 | 88.0%, 4/4 |
| S-0023 | ref, 0/10 | 98.5%, 1/10 | 99.5%, 0/10 | 97.3%, 23/10 | 99.0%, 12/10 | 99.5%, 23/10 | 99.5%, 1/10 | 99.7%, 0/10 | 90.0%, 4/10 |
| S-0024 | ref, 0/8 | 98.5%, 4/8 | 99.7%, 0/8 | 99.4%, 8/8 | 98.4%, 6/8 | 99.7%, 8/8 | 99.7%, 4/8 | 99.7%, 0/8 | 94.6%, 7/8 |
| S-0026 | ref, 0/1 | 95.9%, 0/1 | 98.0%, 0/1 | 99.5%, 3/1 | 96.1%, 1/1 | 98.0%, 3/1 | 98.0%, 0/1 | 99.1%, 0/1 | 91.9%, 1/1 |
| S-0028 | ref, 0/15 | 98.7%, 11/15 | 99.9%, 0/15 | 99.6%, 12/15 | 98.7%, 11/15 | 99.9%, 12/15 | 99.9%, 11/15 | 99.9%, 0/15 | 93.4%, 16/15 |
| S-0029 | ref, 0/6 | 99.3%, 1/6 | 99.8%, 0/6 | 99.3%, 7/6 | 99.3%, 9/6 | 99.8%, 7/6 | 99.8%, 1/6 | 99.7%, 0/6 | 92.7%, 6/6 |
| S-0030 | ref, 0/4 | 98.8%, 5/4 | 99.5%, 0/4 | 98.5%, 3/4 | 96.4%, 6/4 | 99.5%, 3/4 | 99.5%, 5/4 | 99.8%, 0/4 | 89.0%, 2/4 |
| S-0035 | ref, 0/9 | 83.3%, 2/9 | 87.0%, 0/9 | 83.1%, 9/9 | 84.2%, 6/9 | 87.0%, 9/9 | 87.0%, 2/9 | 86.3%, 0/9 | 81.5%, 4/9 |
| S-0036 | ref, 0/4 | 99.8%, 2/4 | 99.5%, 0/4 | 99.3%, 6/4 | 92.4%, 1/4 | 99.5%, 6/4 | 99.5%, 2/4 | 100.0%, 0/4 | 90.7%, 4/4 |
| S-0037 | ref, 0/2 | 99.2%, 2/2 | 99.7%, 0/2 | 99.3%, 6/2 | 99.0%, 4/2 | 99.7%, 6/2 | 99.7%, 2/2 | 99.6%, 0/2 | 85.5%, 2/2 |
| S-0040 | ref, 0/3 | 99.1%, 3/3 | 99.8%, 0/3 | 99.5%, 6/3 | 99.0%, 3/3 | 99.8%, 6/3 | 99.8%, 3/3 | 99.9%, 0/3 | 91.7%, 2/3 |

## Does the fusion beat its members? ensemble (members: liteparse, pdfjs, pdf-inspector, pdf-oxide)

The `ensemble` is the **bundled low-fidelity reader**: a composite over liteparse, pdfjs, pdf-inspector, pdf-oxide (Node-native, bundled), built by `adapters/ensemble.mjs` from their cached results under the rules in `fusion-rules.json` (no engine is run). grobid and docling are **not members**: they are on-demand high-fidelity plugins, shown only as reference columns for "what a high-fidelity plugin adds". poppler is the text baseline, never a member.

Compared on the 24 papers all members and the ensemble have (S-0001, S-0002, S-0004, S-0005, S-0007, S-0008, S-0009, S-0010, S-0011, S-0012, S-0014, S-0018, S-0019, S-0022, S-0023, S-0024, S-0026, S-0028, S-0029, S-0030, S-0035, S-0036, S-0037, S-0040). "Ensemble >= best member" is judged on the metric named in each row against the best of the four members only; the rule printed beside the row is the ranked source list that produced that part of the ensemble (`first member with the purpose for the paper`, agreement of 2+ members = high confidence, canonical text: `pdfjs`).

| Purpose | Metric | Rule beside it | Ensemble | Best member | Ensemble equals | >= best member? |
| --- | --- | --- | --- | --- | --- | --- |
| Text | coverage without the reference list | text: pdfjs (canonical blocks) | 98.7% | 98.7% (pdfjs) | pdfjs | yes |
| Regions | share of blocks with an inside-page region | regions: liteparse > pdfjs | 99.4% | 100.0% (liteparse) | pdfjs | **NO** |
| Tables | table recall (count proxy) | tables: liteparse > pdf-inspector | 95.5% | 95.5% (liteparse) | liteparse | yes |
| Tables | caption-proximity recall (within 1.5 lines; engines with table regions) | tables: liteparse > pdf-inspector | 60.6% | 60.6% (liteparse) | liteparse | yes |
| Tables | tables detected beyond expected (false-positive proxy, lower is better; members detecting none are left out) | tables: liteparse > pdf-inspector | 112 | 30 (pdf-oxide) | liteparse | **NO** |
| Tables | tables with cell structure | tables: liteparse > pdf-inspector | 217 | 217 (liteparse) | liteparse | yes |
| Figures | figure recall (count proxy) | figures: pdf-inspector | 64.0% | 83.9% (pdf-oxide) | none | **NO** |
| Figures | caption-proximity recall (`Fig. N` within 1.5 lines of a figure region; ensemble figures need a caption by construction) | figures: pdf-inspector | 61.3% | 61.3% (pdf-inspector, pdf-oxide) | pdf-inspector, pdf-oxide | yes |
| Figures | figures detected beyond expected (lower is better) | figures: pdf-inspector | 27 | 346 (liteparse) | none | yes |
| Headings | numbered headings in increasing order | headings: liteparse > pdfjs | 106 | 294 (pdfjs) | none | **NO** |
| Headings | share in increasing order | headings: liteparse > pdfjs | 75.7% | 97.4% (pdf-oxide) | none | **NO** |
| Retrieval | queries found in top 5 | canonical blocks + heading kinds | 7 | 8 (pdf-inspector) | liteparse, pdfjs, pdf-oxide | **NO** |
| Retrieval | queries found in top 1 | canonical blocks + heading kinds | 5 | 5 (liteparse, pdfjs, pdf-oxide) | liteparse, pdfjs, pdf-oxide | yes |
| Cost | median seconds per paper (ensemble = sum of its members', lower is better) | all members run | 5.07 | 0.43 (liteparse) | none | **NO** |

**Where the fusion does not help (computed from the table above):**

- Strictly better than every member that has a value (a lower-is-better count can be a hollow win when recall is low, see its recall row): Figures / figures detected beyond expected (lower is better).
- Only equal to its best member (adds nothing over it): Text / coverage without the reference list (= pdfjs); Tables / table recall (count proxy) (= liteparse); Tables / caption-proximity recall (within 1.5 lines; engines with table regions) (= liteparse); Tables / tables with cell structure (= liteparse); Figures / caption-proximity recall (`Fig. N` within 1.5 lines of a figure region; ensemble figures need a caption by construction) (= pdf-inspector, pdf-oxide); Retrieval / queries found in top 1 (= liteparse, pdfjs, pdf-oxide).
- Worse than the best member: Regions / share of blocks with an inside-page region (liteparse); Tables / tables detected beyond expected (false-positive proxy, lower is better; members detecting none are left out) (pdf-oxide); Figures / figure recall (count proxy) (pdf-oxide); Headings / numbered headings in increasing order (pdfjs); Headings / share in increasing order (pdf-oxide); Retrieval / queries found in top 5 (pdf-inspector); Cost / median seconds per paper (ensemble = sum of its members', lower is better) (liteparse).
- By construction the ensemble's blocks, regions and retrieval text are the canonical member's (`pdfjs`); other members only annotate them. Retrieval can therefore differ from that member only through the heading kinds the fusion sets, and region quality cannot exceed the canonical member's own boxes.

### Which member served each purpose

Rule: the first member of the ranked list that has an aligned element of the purpose for the paper; counts are papers.

| Purpose | Ranked members | Papers served by |
| --- | --- | --- |
| regions | liteparse > pdfjs | liteparse 24 |
| tables | liteparse > pdf-inspector | liteparse 23, nobody 1 |
| headings | liteparse > pdfjs | liteparse 24 |
| figures | pdf-inspector | nobody 6, pdf-inspector 18 |

**Served by the bundled reader:** text, regions, tables, headings, figures. **Not served by the bundled reader (needs a high-fidelity plugin, not a degradation):** formulas, references.

What a high-fidelity plugin adds (reference columns, **not members**; each on the papers it shares with the ensemble):

| Plugin | Formulas detected | References read | Table recall | Figure recall | Coverage w/o refs |
| --- | --- | --- | --- | --- | --- |
| grobid (23 papers) | 324 (324 with text) vs ensemble 0 | 905 (518 with DOI) vs ensemble 0 | 80.0% vs ensemble 95.5% | 97.0% vs ensemble 64.0% | 88.4% vs ensemble 98.6% |
| docling (4 papers) | 61 (61 with text) vs ensemble 0 | not read vs ensemble 0 | 97.3% vs ensemble 91.9% | 100.0% vs ensemble 91.2% | 95.6% vs ensemble 95.1% |

### Confidence, unaligned contributions, degraded purposes

| Element | Kept | High confidence (2+ members) | Low (1 member) |
| --- | --- | --- | --- |
| blocks | 8190 | 6020 (73.5%) | 2170 |
| headings | 446 | 283 (63.5%) | 163 |
| tables | 217 | 86 (39.6%) | 131 |
| figures | 198 | 198 (100.0%) | 0 |

Note: figures are 100% high confidence because only captioned figures are kept and two engines reporting the same captioned image agree by caption number: that agreement says the caption is real, not that the box is right.

Alternatives kept apart (aligned, not agreeing with the served source, `preferred: false`): headings/pdfjs 313, tables/pdf-inspector 44, tables/pdf-oxide 44, headings/pdf-inspector 56, figures/pdf-oxide 1, headings/pdf-oxide 2.

Unaligned contributions per engine. Rule 2: block regions and headings attach to canonical blocks (region overlap, else a 0.8 text match); tables, figures and formulas are standalone elements keyed by page + region and are never forced onto a text block, so only an element with no region at all can be unaligned (when its text matches no block on the page). In brackets: of all the engine reported, and how many of those had no region:

| Engine | regions | headings | tables | figures | images kept as `image` (no `Fig. N` caption; deduplicated across members, credited to the first) |
| --- | ---: | ---: | ---: | ---: | ---: |
| liteparse | 294 (of 5380) | 84 (of 530) | 0 (of 217; 0 without a region) | 0 (of 447; 0 without a region) | 0 |
| pdfjs | 0 (of 8190) | 0 (of 487) | 0 (of 0; 0 without a region) | 0 (of 0; 0 without a region) | 0 |
| pdf-inspector | 856 (of 5810) | 132 (of 626) | 56 (of 173; 62 without a region) | 0 (of 1007; 0 without a region) | 809 |
| pdf-oxide | 2805 (of 9784) | 29 (of 153) | 0 (of 83; 0 without a region) | 0 (of 1009; 0 without a region) | 1 |

Degraded purposes (a member without a cache for the paper): none: 24 papers. Members missing per paper: none: 24.

Region annotation: 41.3% of the canonical blocks carry a layout annotation from liteparse (the first-ranked regions source); the block's own region stays the canonical member's.

## Does the fusion beat its members? ensemble-pure (members: pdfjs, pdf-oxide)

The `ensemble-pure` is the **pure JS/WASM variant** of it (no native addons): a composite over pdfjs, pdf-oxide (Node-native, bundled), built by `adapters/ensemble-pure.mjs` from their cached results under the rules in `fusion-rules.pure.json` (no engine is run). grobid and docling are **not members**: they are on-demand high-fidelity plugins, shown only as reference columns for "what a high-fidelity plugin adds". poppler is the text baseline, never a member.

Compared on the 24 papers all members and the ensemble have (S-0001, S-0002, S-0004, S-0005, S-0007, S-0008, S-0009, S-0010, S-0011, S-0012, S-0014, S-0018, S-0019, S-0022, S-0023, S-0024, S-0026, S-0028, S-0029, S-0030, S-0035, S-0036, S-0037, S-0040). "Ensemble >= best member" is judged on the metric named in each row against the best of the four members only; the rule printed beside the row is the ranked source list that produced that part of the ensemble (`first member with the purpose for the paper`, agreement of 2+ members = high confidence, canonical text: `pdfjs`).

| Purpose | Metric | Rule beside it | Ensemble | Best member | Ensemble equals | >= best member? |
| --- | --- | --- | --- | --- | --- | --- |
| Text | coverage without the reference list | text: pdfjs (canonical blocks) | 98.7% | 98.7% (pdfjs) | pdfjs | yes |
| Regions | share of blocks with an inside-page region | regions: pdfjs | 99.4% | 99.4% (pdfjs) | pdfjs | yes |
| Tables | table recall (count proxy) | tables: pdf-oxide | 48.2% | 48.2% (pdf-oxide) | pdf-oxide | yes |
| Tables | caption-proximity recall (within 1.5 lines; engines with table regions) | tables: pdf-oxide | 4.6% | 4.6% (pdf-oxide) | pdf-oxide | yes |
| Tables | tables detected beyond expected (false-positive proxy, lower is better; members detecting none are left out) | tables: pdf-oxide | 30 | 30 (pdf-oxide) | pdf-oxide | yes |
| Tables | tables with cell structure | tables: pdf-oxide | 83 | 83 (pdf-oxide) | pdf-oxide | yes |
| Figures | figure recall (count proxy) | figures: pdf-oxide | 64.4% | 83.9% (pdf-oxide) | none | **NO** |
| Figures | caption-proximity recall (`Fig. N` within 1.5 lines of a figure region; ensemble figures need a caption by construction) | figures: pdf-oxide | 61.3% | 61.3% (pdf-oxide) | pdf-oxide | yes |
| Figures | figures detected beyond expected (lower is better) | figures: pdf-oxide | 27 | 785 (pdf-oxide) | none | yes |
| Headings | numbered headings in increasing order | headings: pdfjs > pdf-oxide | 294 | 294 (pdfjs) | pdfjs | yes |
| Headings | share in increasing order | headings: pdfjs > pdf-oxide | 77.0% | 97.4% (pdf-oxide) | pdfjs | **NO** |
| Retrieval | queries found in top 5 | canonical blocks + heading kinds | 7 | 7 (pdfjs, pdf-oxide) | pdfjs, pdf-oxide | yes |
| Retrieval | queries found in top 1 | canonical blocks + heading kinds | 5 | 5 (pdfjs, pdf-oxide) | pdfjs, pdf-oxide | yes |
| Cost | median seconds per paper (ensemble = sum of its members', lower is better) | all members run | 3.76 | 0.81 (pdfjs) | none | **NO** |

**Where the fusion does not help (computed from the table above):**

- Strictly better than every member that has a value (a lower-is-better count can be a hollow win when recall is low, see its recall row): Figures / figures detected beyond expected (lower is better).
- Only equal to its best member (adds nothing over it): Text / coverage without the reference list (= pdfjs); Regions / share of blocks with an inside-page region (= pdfjs); Tables / table recall (count proxy) (= pdf-oxide); Tables / caption-proximity recall (within 1.5 lines; engines with table regions) (= pdf-oxide); Tables / tables detected beyond expected (false-positive proxy, lower is better; members detecting none are left out) (= pdf-oxide); Tables / tables with cell structure (= pdf-oxide); Figures / caption-proximity recall (`Fig. N` within 1.5 lines of a figure region; ensemble figures need a caption by construction) (= pdf-oxide); Headings / numbered headings in increasing order (= pdfjs); Retrieval / queries found in top 5 (= pdfjs, pdf-oxide); Retrieval / queries found in top 1 (= pdfjs, pdf-oxide).
- Worse than the best member: Figures / figure recall (count proxy) (pdf-oxide); Headings / share in increasing order (pdf-oxide); Cost / median seconds per paper (ensemble = sum of its members', lower is better) (pdfjs).
- By construction the ensemble's blocks, regions and retrieval text are the canonical member's (`pdfjs`); other members only annotate them. Retrieval can therefore differ from that member only through the heading kinds the fusion sets, and region quality cannot exceed the canonical member's own boxes.

### Which member served each purpose

Rule: the first member of the ranked list that has an aligned element of the purpose for the paper; counts are papers.

| Purpose | Ranked members | Papers served by |
| --- | --- | --- |
| regions | pdfjs | pdfjs 24 |
| tables | pdf-oxide | pdf-oxide 20, nobody 4 |
| headings | pdfjs > pdf-oxide | pdfjs 24 |
| figures | pdf-oxide | nobody 6, pdf-oxide 18 |

**Served by the bundled reader:** text, regions, tables, headings, figures. **Not served by the bundled reader (needs a high-fidelity plugin, not a degradation):** formulas, references.

What a high-fidelity plugin adds (reference columns, **not members**; each on the papers it shares with the ensemble):

| Plugin | Formulas detected | References read | Table recall | Figure recall | Coverage w/o refs |
| --- | --- | --- | --- | --- | --- |
| grobid (23 papers) | 324 (324 with text) vs ensemble 0 | 905 (518 with DOI) vs ensemble 0 | 80.0% vs ensemble 48.2% | 97.0% vs ensemble 64.4% | 88.4% vs ensemble 98.6% |
| docling (4 papers) | 61 (61 with text) vs ensemble 0 | not read vs ensemble 0 | 97.3% vs ensemble 40.5% | 100.0% vs ensemble 91.2% | 95.6% vs ensemble 95.1% |

### Confidence, unaligned contributions, degraded purposes

| Element | Kept | High confidence (2+ members) | Low (1 member) |
| --- | --- | --- | --- |
| blocks | 8190 | 5079 (62.0%) | 3111 |
| headings | 487 | 102 (20.9%) | 385 |
| tables | 83 | 0 (0.0%) | 83 |
| figures | 199 | 0 (0.0%) | 199 |

Note: figures are 100% high confidence because only captioned figures are kept and two engines reporting the same captioned image agree by caption number: that agreement says the caption is real, not that the box is right.

Alternatives kept apart (aligned, not agreeing with the served source, `preferred: false`): headings/pdf-oxide 22.

Unaligned contributions per engine. Rule 2: block regions and headings attach to canonical blocks (region overlap, else a 0.8 text match); tables, figures and formulas are standalone elements keyed by page + region and are never forced onto a text block, so only an element with no region at all can be unaligned (when its text matches no block on the page). In brackets: of all the engine reported, and how many of those had no region:

| Engine | regions | headings | tables | figures | images kept as `image` (no `Fig. N` caption; deduplicated across members, credited to the first) |
| --- | ---: | ---: | ---: | ---: | ---: |
| pdfjs | 0 (of 8190) | 0 (of 487) | 0 (of 0; 0 without a region) | 0 (of 0; 0 without a region) | 0 |
| pdf-oxide | 2805 (of 9784) | 29 (of 153) | 0 (of 83; 0 without a region) | 0 (of 1009; 0 without a region) | 810 |

Degraded purposes (a member without a cache for the paper): none: 24 papers. Members missing per paper: none: 24.

Region annotation: 0.0% of the canonical blocks carry a layout annotation from pdfjs (the first-ranked regions source); the block's own region stays the canonical member's.

## What do the native members buy? One at a time and together

Four composites on the same 24 papers, plus the two single-native leave-one-out variants. `ensemble-pure` = pdfjs + pdf-oxide (pure JS/WASM); `ensemble-no-liteparse` = pdfjs + pdf-inspector + pdf-oxide; `ensemble-no-inspector` = liteparse + pdfjs + pdf-oxide; `ensemble` = liteparse + pdfjs + pdf-inspector + pdf-oxide. The native addons are liteparse and pdf-inspector. **liteparse adds** = ensemble minus ensemble-no-liteparse; **pdf-inspector adds** = ensemble minus ensemble-no-inspector; **both** = ensemble minus ensemble-pure (higher is better unless marked). Rankings: the leave-one-out files are the four-member ranking minus the removed member, so `ensemble-no-inspector` has no figure source (pdf-oxide is not ranked for figures in the four-member file) and `ensemble-no-liteparse` takes tables from pdf-inspector alone; the pure lists put pdf-oxide as table and figure source. Part of any difference is therefore the ranking, not the engine.

| Purpose | Metric | ensemble-pure | ensemble-no-liteparse | ensemble-no-inspector | ensemble | liteparse adds | pdf-inspector adds | both add |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Regions | blocks with an inside-page region | 99.4% | 99.4% | 99.4% | 99.4% | 0.0 pt (nothing) | 0.0 pt (nothing) | 0.0 pt (nothing) |
| Regions | blocks with a layout annotation from another member | 62.0% | 68.7% | 70.2% | 73.5% | +4.8 pt (adds) | +3.3 pt (adds) | +11.5 pt (adds) |
| Tables | table recall (count proxy) | 48.2% | 63.6% | 95.5% | 95.5% | +31.8 pt (adds) | 0.0 pt (nothing) | +47.3 pt (adds) |
| Tables | caption-proximity recall | 4.6% | 40.4% | 60.6% | 60.6% | +20.2 pt (adds) | 0.0 pt (nothing) | +56.0 pt (adds) |
| Tables | tables kept | 83 | 117 | 217 | 217 | +100 (adds) | 0 (nothing) | +134 (adds) |
| Tables | tables beyond expected (lower is better) | 30 | 47 | 112 | 112 | +65 (**worse**) | 0 (nothing) | +82 (**worse**) |
| Tables | tables with cell structure | 83 | 117 | 217 | 217 | +100 (adds) | 0 (nothing) | +134 (adds) |
| Tables | share of kept tables with high confidence | 0.0% | 24.8% | 17.5% | 39.6% | +14.8 pt (adds) | +22.1 pt (adds) | +39.6 pt (adds) |
| Headings | numbered headings in increasing order | 294 | 294 | 106 | 106 | -188 (**worse**) | 0 (nothing) | -188 (**worse**) |
| Headings | share in increasing order | 77.0% | 77.0% | 75.7% | 75.7% | -1.2 pt (**worse**) | 0.0 pt (nothing) | -1.2 pt (**worse**) |
| Figures | figure recall (count proxy) | 64.4% | 64.0% | 0.0% | 64.0% | 0.0 pt (nothing) | +64.0 pt (adds) | -0.4 pt (**worse**) |
| Figures | caption-proximity recall | 61.3% | 61.3% | n/a | 61.3% | 0.0 pt (nothing) | n/a | 0.0 pt (nothing) |
| Figures | figures kept | 199 | 198 | 0 | 198 | 0 (nothing) | +198 (adds) | -1 (**worse**) |
| Figures | figures beyond expected (lower is better) | 27 | 27 | 0 | 27 | 0 (nothing) | +27 (**worse**) | 0 (nothing) |
| Text | coverage without the reference list | 98.7% | 98.7% | 98.7% | 98.7% | 0.0 pt (nothing) | 0.0 pt (nothing) | 0.0 pt (nothing) |
| Retrieval | queries in top 5 | 7 | 7 | 7 | 7 | 0 (nothing) | 0 (nothing) | 0 (nothing) |
| Retrieval | queries in top 1 | 5 | 5 | 5 | 5 | 0 (nothing) | 0 (nothing) | 0 (nothing) |
| Cost | median seconds per paper (sum over members; lower is better) | 3.76 | 4.66 | 4.16 | 5.07 | +0.41 (**worse**) | +0.91 (**worse**) | +1.31 (**worse**) |

**What each native addon buys (computed from the table above):**

- liteparse: adds Regions / blocks with a layout annotation from another member; Tables / table recall (count proxy); Tables / caption-proximity recall; Tables / tables kept; Tables / tables with cell structure; Tables / share of kept tables with high confidence. Nothing: Regions / blocks with an inside-page region; Figures / figure recall (count proxy); Figures / caption-proximity recall; Figures / figures kept; Figures / figures beyond expected (lower is better); Text / coverage without the reference list; Retrieval / queries in top 5; Retrieval / queries in top 1. Worse: Tables / tables beyond expected (lower is better); Headings / numbered headings in increasing order; Headings / share in increasing order; Cost / median seconds per paper (sum over members; lower is better).
- pdf-inspector: adds Regions / blocks with a layout annotation from another member; Tables / share of kept tables with high confidence; Figures / figure recall (count proxy); Figures / figures kept. Nothing: Regions / blocks with an inside-page region; Tables / table recall (count proxy); Tables / caption-proximity recall; Tables / tables kept; Tables / tables beyond expected (lower is better); Tables / tables with cell structure; Headings / numbered headings in increasing order; Headings / share in increasing order; Text / coverage without the reference list; Retrieval / queries in top 5; Retrieval / queries in top 1. Worse: Figures / figures beyond expected (lower is better); Cost / median seconds per paper (sum over members; lower is better).
- both natives vs pure: adds Regions / blocks with a layout annotation from another member; Tables / table recall (count proxy); Tables / caption-proximity recall; Tables / tables kept; Tables / tables with cell structure; Tables / share of kept tables with high confidence. Nothing: Regions / blocks with an inside-page region; Figures / caption-proximity recall; Figures / figures beyond expected (lower is better); Text / coverage without the reference list; Retrieval / queries in top 5; Retrieval / queries in top 1. Worse: Tables / tables beyond expected (lower is better); Headings / numbered headings in increasing order; Headings / share in increasing order; Figures / figure recall (count proxy); Figures / figures kept; Cost / median seconds per paper (sum over members; lower is better).
- Block text, block regions and retrieval text are pdfjs's in every composite, so no native addon can change text coverage or the regions metric; they change layout annotations, headings, tables and figures.

## Tuned rules on held-out papers

The ranking of each purpose is derived from measured results by `tune-rules.mjs` (printed in its output and stored in `fusion-rules.tuned.json`). To avoid judging a rule on the data it was fitted on, the 24 papers are split by sorted source id, alternating (A = 1st, 3rd, ...; B = 2nd, 4th, ...); the ranking derived on one half is applied to the other, and every number below is on papers the ranking never saw. The `ensemble-tuned` / `ensemble-router` columns of the cache (derived on all 24 papers) are in-sample and are not used here. The router has the same ranking but no alignment, agreement or captions: each purpose is taken as is from the first-ranked member that has it (text and regions from the first-ranked text member).

**Rule** (members ranked by the primary metric, then the secondary; members tied on both are listed as ties; a member without the capability is left out): text: coverage of the baseline words without the reference list (mean over papers), then coverage of all baseline words; regions: share of blocks with an inside-page region, then share of blocks with any region; headings: numbered headings in strictly increasing order, summed over the papers where the member has at least 3 numbered headings, then share of those numbered headings in increasing order; tables: table caption-proximity recall (members with table regions only), then table count recall = min(detected, expected) / expected; figures: figure caption-proximity recall (members with figure regions only), then figure count recall = min(detected, expected) / expected.

**Derived rankings** (first = source of truth):

| Purpose | Derived on half A | Derived on half B | Rankings identical? | First-ranked identical? |
| --- | --- | --- | --- | --- |
| text | pdfjs > liteparse > pdf-oxide > pdf-inspector | pdfjs > pdf-oxide > liteparse > pdf-inspector | **no** | yes |
| regions | liteparse > pdfjs > pdf-inspector > pdf-oxide | liteparse > pdfjs > pdf-inspector > pdf-oxide (ties: liteparse = pdfjs) | yes | yes |
| headings | pdfjs > pdf-inspector > liteparse > pdf-oxide | pdfjs > pdf-inspector > pdf-oxide > liteparse | **no** | yes |
| tables | liteparse > pdf-inspector > pdf-oxide | liteparse > pdf-inspector > pdf-oxide | yes | yes |
| figures | pdf-oxide > pdf-inspector > liteparse | pdf-inspector > pdf-oxide > liteparse (ties: pdf-inspector = pdf-oxide) | **no** | **no** |

Four-member untuned rule for comparison: text pdfjs; regions liteparse > pdfjs; tables liteparse > pdf-inspector; headings liteparse > pdfjs; figures pdf-inspector.

### Held-out: half A (12 papers, ranking derived on B)

| Purpose: primary metric (secondary) | liteparse | pdfjs | pdf-inspector | pdf-oxide | untuned ensemble | ensemble-pure | tuned (held-out) | router (held-out) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| text: coverage of the baseline words without the reference list | 97.3% (97.5%) | 98.2% (98.4%) | 96.2% (96.5%) | 97.2% (97.4%) | 98.2% (98.4%) | 98.2% (98.4%) | 98.2% (98.4%) | 98.2% (98.4%) |
| regions: share of blocks with an inside-page region | 100.0% (100.0%) | 98.7% (100.0%) | 84.3% (85.9%) | 67.2% (67.2%) | 98.7% (100.0%) | 98.7% (100.0%) | 98.7% (100.0%) | 98.7% (100.0%) |
| headings: numbered headings in strictly increasing order | 61 (100.0%) | 126 (85.1%) | 82 (69.5%) | 0 (n/a) | 55 (100.0%) | 126 (85.1%) | 126 (85.1%) | 126 (85.1%) |
| tables: table caption-proximity recall | 50.0% (97.6%) | n/a (0.0%) | 35.7% (92.9%) | 2.4% (33.3%) | 50.0% (97.6%) | 2.4% (33.3%) | 50.0% (97.6%) | 50.0% (100.0%) |
| figures: figure caption-proximity recall | 20.1% (21.0%) | n/a (0.0%) | 47.0% (78.3%) | 47.0% (79.7%) | 47.0% (48.6%) | 47.0% (49.3%) | 47.0% (48.6%) | 47.0% (78.3%) |

| Purpose | Rule (ranking applied) | Tuned | Router | Untuned ensemble | ensemble-pure | Best single member | Tuned vs best member | Tuned vs router (primary) | Secondary: tuned / router |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| text | pdfjs > pdf-oxide > liteparse > pdf-inspector | 98.2% | 98.2% | 98.2% | 98.2% | 98.2% (pdfjs) | equal | equal | 98.4% / 98.4% |
| regions | liteparse > pdfjs > pdf-inspector > pdf-oxide | 98.7% | 98.7% | 98.7% | 98.7% | 100.0% (liteparse) | **worse** | equal | 100.0% / 100.0% |
| headings | pdfjs > pdf-inspector > pdf-oxide > liteparse | 126 | 126 | 55 | 126 | 126 (pdfjs) | equal | equal | 85.1% / 85.1% |
| tables | liteparse > pdf-inspector > pdf-oxide | 50.0% | 50.0% | 50.0% | 2.4% | 50.0% (liteparse) | equal | equal | 97.6% / 100.0% |
| figures | pdf-inspector > pdf-oxide > liteparse | 47.0% | 47.0% | 47.0% | 47.0% | 47.0% (pdf-inspector, pdf-oxide) | equal | equal | 48.6% / 78.3% |

### Held-out: half B (12 papers, ranking derived on A)

| Purpose: primary metric (secondary) | liteparse | pdfjs | pdf-inspector | pdf-oxide | untuned ensemble | ensemble-pure | tuned (held-out) | router (held-out) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| text: coverage of the baseline words without the reference list | 98.5% (98.4%) | 99.2% (99.2%) | 97.3% (97.6%) | 98.7% (98.8%) | 99.2% (99.2%) | 99.2% (99.2%) | 99.2% (99.2%) | 99.2% (99.2%) |
| regions: share of blocks with an inside-page region | 100.0% (100.0%) | 100.0% (100.0%) | 84.4% (84.4%) | 71.9% (71.9%) | 100.0% (100.0%) | 100.0% (100.0%) | 100.0% (100.0%) | 100.0% (100.0%) |
| headings: numbered headings in strictly increasing order | 62 (64.6%) | 167 (72.0%) | 164 (78.5%) | 75 (100.0%) | 50 (59.5%) | 167 (72.0%) | 167 (72.0%) | 167 (72.0%) |
| tables: table caption-proximity recall | 67.2% (94.1%) | n/a (0.0%) | 43.3% (73.5%) | 6.0% (57.4%) | 67.2% (94.1%) | 6.0% (57.4%) | 67.2% (94.1%) | 67.2% (94.1%) |
| figures: figure caption-proximity recall | 46.5% (55.8%) | n/a (0.0%) | 76.4% (88.4%) | 76.4% (88.4%) | 76.4% (80.6%) | 76.4% (80.6%) | 76.4% (80.6%) | 76.4% (88.4%) |

| Purpose | Rule (ranking applied) | Tuned | Router | Untuned ensemble | ensemble-pure | Best single member | Tuned vs best member | Tuned vs router (primary) | Secondary: tuned / router |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| text | pdfjs > liteparse > pdf-oxide > pdf-inspector | 99.2% | 99.2% | 99.2% | 99.2% | 99.2% (pdfjs) | equal | equal | 99.2% / 99.2% |
| regions | liteparse > pdfjs > pdf-inspector > pdf-oxide | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% (liteparse, pdfjs) | equal | equal | 100.0% / 100.0% |
| headings | pdfjs > pdf-inspector > liteparse > pdf-oxide | 167 | 167 | 50 | 167 | 167 (pdfjs) | equal | equal | 72.0% / 72.0% |
| tables | liteparse > pdf-inspector > pdf-oxide | 67.2% | 67.2% | 67.2% | 6.0% | 67.2% (liteparse) | equal | equal | 94.1% / 94.1% |
| figures | pdf-oxide > pdf-inspector > liteparse | 76.4% | 76.4% | 76.4% | 76.4% | 76.4% (pdf-inspector, pdf-oxide) | equal | equal | 80.6% / 88.4% |

### Held-out: all 24 papers, each judged with the ranking derived on the other half

| Purpose: primary metric (secondary) | liteparse | pdfjs | pdf-inspector | pdf-oxide | untuned ensemble | ensemble-pure | tuned (held-out) | router (held-out) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| text: coverage of the baseline words without the reference list | 97.9% (98.0%) | 98.7% (98.8%) | 96.8% (97.0%) | 97.9% (98.1%) | 98.7% (98.8%) | 98.7% (98.8%) | 98.7% (98.8%) | 98.7% (98.8%) |
| regions: share of blocks with an inside-page region | 100.0% (100.0%) | 99.4% (100.0%) | 84.3% (85.0%) | 69.6% (69.6%) | 99.4% (100.0%) | 99.4% (100.0%) | 99.4% (100.0%) | 99.4% (100.0%) |
| headings: numbered headings in strictly increasing order | 123 (78.3%) | 293 (77.1%) | 246 (75.2%) | 75 (100.0%) | 105 (75.5%) | 293 (77.1%) | 293 (77.1%) | 293 (77.1%) |
| tables: table caption-proximity recall | 60.6% (95.5%) | n/a (0.0%) | 40.4% (80.9%) | 4.6% (48.2%) | 60.6% (95.5%) | 4.6% (48.2%) | 60.6% (95.5%) | 60.6% (96.4%) |
| figures: figure caption-proximity recall | 33.0% (37.8%) | n/a (0.0%) | 61.3% (83.1%) | 61.3% (83.9%) | 61.3% (64.0%) | 61.3% (64.4%) | 61.3% (64.0%) | 61.3% (83.1%) |

| Purpose | Rule (ranking applied) | Tuned | Router | Untuned ensemble | ensemble-pure | Best single member | Tuned vs best member | Tuned vs router (primary) | Secondary: tuned / router |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| text | per paper, the other half's ranking | 98.7% | 98.7% | 98.7% | 98.7% | 98.7% (pdfjs) | equal | equal | 98.8% / 98.8% |
| regions | per paper, the other half's ranking | 99.4% | 99.4% | 99.4% | 99.4% | 100.0% (liteparse) | **worse** | equal | 100.0% / 100.0% |
| headings | per paper, the other half's ranking | 293 | 293 | 105 | 293 | 293 (pdfjs) | equal | equal | 77.1% / 77.1% |
| tables | per paper, the other half's ranking | 60.6% | 60.6% | 60.6% | 4.6% | 60.6% (liteparse) | equal | equal | 95.5% / 96.4% |
| figures | per paper, the other half's ranking | 61.3% | 61.3% | 61.3% | 61.3% | 61.3% (pdf-inspector, pdf-oxide) | equal | equal | 64.0% / 83.1% |

Retrieval on all 24 papers (cross-fitted): liteparse top 5 7/20, top 1 5/20; pdfjs top 5 7/20, top 1 5/20; pdf-inspector top 5 8/20, top 1 4/20; pdf-oxide top 5 7/20, top 1 5/20; untuned ensemble top 5 7/20, top 1 5/20; ensemble-pure top 5 7/20, top 1 5/20; tuned (held-out) top 5 7/20, top 1 5/20; router (held-out) top 5 7/20, top 1 5/20.

**Reading (computed from the all-24 held-out table):**

- Tuned ensemble better than the best single member: none; equal: text, headings, tables, figures; worse: regions.
- Tuned ensemble versus the router (same ranking, no alignment or agreement): better none; equal text, regions, headings, tables, figures; worse none. **Where the two are equal or the router is better, the fusion machinery (alignment, deduplication, caption filtering, agreement) adds nothing beyond using the best-ranked member per purpose.** Text and regions are the first-ranked member's blocks in both by construction.
- Where the tuned ensemble and the router differ at all it is on the secondary (count) metric: tables 95.5% tuned against 96.4% router; figures 64.0% tuned against 83.1% router. For tables and figures the machinery drops elements that cannot be tied to a caption or that duplicate another member's. Detected beyond expected (false-positive proxy, lower is better) over the 24 papers: tables 112 tuned against 112 router, figures 27 tuned against 785 router (a router figure list holds every embedded image). So the one measurable benefit of the machinery is fewer extra figures; its price is lower count recall. The proxy cannot say whether the dropped elements were real.
- Regions: the ensemble's block regions are its text member's own boxes, so it cannot reach the best regions member unless that member is also the text member.
- Tuned versus the untuned four-member ensemble: better headings; equal text, regions, tables, figures; worse none.
- Do the halves agree on the ranking? text no, regions yes, headings no, tables yes, figures no. Where they do not, the ranking is not stable on 12 papers and the held-out comparison is the honest one.

## Low-fidelity layout provider (slice 1)

The bundled provider `lowfi` (`packages/harness/src/lowfi-provider.ts`: pdfjs-dist for text, headings and images; liteparse for tables and layout blocks; figures only with a `Fig. N` caption in reach) run for real through `adapters/lowfi.mjs`, which reads back the STORED raw output (`pdf-layout@1`) with the product parser. Papers: 23 of 24; **S-0002 not read**: the product's PDF limits (100 pages) stop it, exactly as they stop `pdfjs-text@1`. Columns marked 24 are the same engine on all 24 papers. `ensemble-router` and `ensemble-tuned` are the in-sample composites of the cache (derived on all 24 papers), `ensemble` the untuned four-member one.

| Metric | lowfi (23) | lowfi-pdfjs-only (23) | ensemble-router (23) | ensemble-tuned (23) | ensemble (23) | pdfjs (23) | liteparse (23) | ensemble-router (24) | ensemble-tuned (24) | ensemble (24) | pdfjs (24) | liteparse (24) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Tables: caption-proximity recall | 60.6% (66/109) | n/a (0/109) | 60.6% (66/109) | 60.6% (66/109) | 60.6% (66/109) | n/a (0/109) | 60.6% (66/109) | 60.6% (66/109) | 60.6% (66/109) | 60.6% (66/109) | n/a (0/109) | 60.6% (66/109) |
| Tables: count recall (min(detected, expected) / expected) | 95.5% | 0.0% | 96.4% | 95.5% | 95.5% | 0.0% | 95.5% | 96.4% | 95.5% | 95.5% | 0.0% | 95.5% |
| Tables kept | 159 | 0 | 161 | 160 | 160 | 0 | 160 | 218 | 217 | 217 | 0 | 217 |
| Tables beyond expected (lower is better) | 54 | 0 | 55 | 55 | 55 | 0 | 55 | 112 | 112 | 112 | 0 | 112 |
| Tables with cell structure | 159 | 0 | 161 | 160 | 160 | 0 | 160 | 218 | 217 | 217 | 0 | 217 |
| Figures: caption-proximity recall | 61.3% (160/261) | 61.3% (160/261) | 61.3% (160/261) | 61.3% (160/261) | 61.3% (160/261) | n/a (0/261) | 33.0% (86/261) | 61.3% (160/261) | 61.3% (160/261) | 61.3% (160/261) | n/a (0/261) | 33.0% (86/261) |
| Figures: count recall | 64.4% | 64.4% | 83.9% | 64.4% | 64.0% | 0.0% | 37.8% | 83.9% | 64.4% | 64.0% | 0.0% | 37.8% |
| Figures kept | 189 | 189 | 496 | 199 | 198 | 0 | 112 | 1009 | 199 | 198 | 0 | 447 |
| Figures beyond expected (lower is better) | 17 | 17 | 272 | 27 | 27 | 0 | 11 | 785 | 27 | 27 | 0 | 346 |
| Text: word coverage without the reference list | 98.7% | 98.6% | 98.6% | 98.6% | 98.6% | 98.6% | 97.9% | 98.7% | 98.7% | 98.7% | 98.7% | 97.9% |
| Text: word coverage of all baseline words | 98.8% | 98.8% | 98.8% | 98.8% | 98.8% | 98.8% | 97.9% | 98.8% | 98.8% | 98.8% | 98.8% | 98.0% |
| Regions: blocks with an inside-page region | 99.3% | 99.3% | 99.2% | 99.2% | 99.2% | 99.2% | 100.0% | 99.4% | 99.4% | 99.4% | 99.4% | 100.0% |
| Cost: median seconds per paper (sum over members for the composites) | 4.63 | 4.17 | 5.02 | 5.02 | 5.02 | 0.79 | 0.42 | 5.07 | 5.07 | 5.07 | 0.81 | 0.43 |

| Retrieval (harness index, 24 queries file) | lowfi (23) | lowfi-pdfjs-only (23) | ensemble-router (23) | ensemble-tuned (23) | ensemble (23) | pdfjs (23) | liteparse (23) | ensemble-router (24) | ensemble-tuned (24) | ensemble (24) | pdfjs (24) | liteparse (24) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| queries in top 5 | 7/20 | 7/20 | 7/20 | 7/20 | 7/20 | 7/20 | 7/20 | 7/20 | 7/20 | 7/20 | 7/20 | 7/20 |
| queries in top 1 | 5/20 | 5/20 | 5/20 | 5/20 | 5/20 | 5/20 | 5/20 | 5/20 | 5/20 | 5/20 | 5/20 | 5/20 |

**lowfi only:** 159 tables kept, 64 with a caption in reach (high confidence) and 95 without (low); 284 embedded images dropped to low-confidence `images` because no `Fig. N` caption was in reach; 0 papers degraded; stored raw output median 96 KiB, largest 379 KiB.

