# pdf-eval

Disposable harness for ADR-0032 decision 10: the same PDFs through several PDF processors, compared per
purpose, with objective proxies (no hand labels). Plain Node ESM; the only dependency is `pdf-oxide-wasm`
(`npm install` here). Needs `pdftotext`/`pdfinfo` (poppler) and the built `packages/*/dist`.

## Run

```sh
node export-pdfs.mjs /tmp/rag-ws/test /tmp/oxide-pdfs   # optional: PDFs already exist there (default dir; PDF_DIR overrides)
node run.mjs poppler                                    # baseline + coverage reference
node run.mjs pdf-oxide
node run.mjs grobid                                     # stored TEI of /tmp/rag-ws/test (GROBID_LIB); --live uses GROBID_URL
node run.mjs docling                                    # exported JSON in docling-out/ or ~/.cache/docling-run/out4
node run.mjs pdfjs && node run.mjs liteparse && node run.mjs pdf-inspector && node run.mjs unpdf   # Node engines
node run.mjs ensemble                                   # the bundled composite: READS cache/ of its members, runs no engine
node report.mjs                                         # writes report.md and report.json
node --test schema.test.mjs align.test.mjs
```

`node run.mjs ENGINE [SOURCE_IDS...] [--force] [--live] [--pdfs DIR]` caches `cache/<engine>/<id>.json`
(git-ignored) and skips what is cached unless `--force`. Every result is checked by `schema.mjs`; a bad
adapter fails loudly. More Docling papers: `./docling-run.sh S-0001 ...` (minutes per paper, never started
by the harness).

## Engines and licences

| Adapter | Package (installed here) | Licence | Gives |
| --- | --- | --- | --- |
| `poppler` | system `pdftotext` | GPL-2.0-or-later (a tool, not linked) | baseline text and boxes |
| `pdf-oxide` | `pdf-oxide-wasm` 0.3.77 | MIT OR Apache-2.0 | markdown, tables, images, span boxes |
| `pdfjs` | `pdfjs-dist` 6.4.299 | Apache-2.0 | text items only; lines, columns, paragraphs, headings are this harness's heuristics; no tables, figures, formulas |
| `liteparse` | `@llamaindex/liteparse` 2.17.0 (OCR off) | Apache-2.0 | layout blocks with boxes, tables with cell boxes, figures |
| `pdf-inspector` | `@firecrawl/pdf-inspector` 1.25.2 | MIT | markdown (headings, tables), page classification, positioned items; regions aligned by this harness |
| `unpdf` | `unpdf` 1.9.1 | MIT | plain text per page only: no boxes, no tables, no figures |
| `grobid` | stored TEI of the library copy (GROBID 0.9.1) | Apache-2.0 | production blocks and regions, tables, figures, formulas, references |
| `docling` | exported JSON | MIT | blocks, tables with cells, pictures, formulas |

`unpdf` installed trivially but only wraps pdf.js text extraction; the `pdfjs` adapter is the richer use of the same engine.

## The ensemble (bundled composite reader, ADR-0032 decision 6)

`adapters/ensemble.mjs` fuses the cached results of the bundled Node-native engines `liteparse`, `pdfjs`, `pdf-inspector`,
`pdf-oxide` into one result; run those four first. GROBID and Docling are on-demand high-fidelity plugins: **not members**,
only comparison columns in the report. The rules are data in `fusion-rules.json` (canonical text member, alignment
thresholds, ranked source list per purpose; an empty list means "not served by the bundled reader", e.g. formulas,
references). `align.mjs` holds the alignment (page + IoU >= 0.3 or centre inside, else same-page token Jaccard >= 0.8).
Contributions that do not align go to `unaligned[]`; elements carry `source`, `confidence` (`high` = 2+ members agree),
`block`/`blockSource`; `degraded` lists purposes whose first-ranked member has no cache for the paper;
non-agreeing elements of other members are kept in `alternatives[]`. `FUSION_RULES=path node run.mjs ensemble --force`
tries a rules variant without editing the file (re-run with the default afterwards: the cache is shared). The report's
section "Does the fusion beat its members?" compares it with the four members only.

`fusion-rules.pure.json` + `adapters/ensemble-pure.mjs` (`node run.mjs ensemble-pure`) is the same composite over the pure JS/WASM
engines only (pdfjs, pdf-oxide); the report's section "What do the native members buy?" sets the two side by side.

Leave-one-out and tuned variants (all read the caches): `fusion-rules.no-liteparse.json`, `fusion-rules.no-inspector.json`
(`ensemble-no-liteparse`, `ensemble-no-inspector`: the four-member ranking minus one member). `node tune-rules.mjs` derives rankings
from measured results (printed, and stored in `fusion-rules.tuned.json` and `fusion-rules.router.json`): on each of two halves of
the papers (alternating by sorted id) and on all papers. The report judges the ranking derived on one half on the other half
("Tuned rules on held-out papers"); the `router` variant takes each purpose as is from the first-ranked member, with no alignment
or agreement, to test what the fusion machinery adds. Run order: members, `node tune-rules.mjs`, then
`node run.mjs ensemble ensemble-pure ...` per adapter, then `node report.mjs`. `node --test *.test.mjs`.

## Adding a processor

Copy `adapters/_template.mjs`; its header states the normalized result. Regions are PDF points, origin at
the top-left of the CropBox (`flipBottomLeft` converts bottom-left engines). `report.mjs` picks up any
engine found in `cache/`.

## Reading the report

It starts with its limits. Each scope (all engines on their shared papers; the engines with most papers)
has one table per purpose, then a "best at" table whose rule is printed beside each row. The numbers are
proxies counted from the poppler text (captions, equation numbers, words), on few papers, on one machine
with other jobs running: they rank, they do not prove.

`adapters/lowfi.mjs` runs the bundled provider itself (`packages/harness/dist`, build first) and reads back its stored `pdf-layout@1` output; `adapters/lowfi-pdfjs-only.mjs` is the same with liteparse unloadable. Their section is at the end of the report ("Low-fidelity layout provider (slice 1)"); they stay outside the shared-paper scopes.
