# ref-eval — references and citation contexts without GROBID (disposable spike)

Question: how much of "A cites B" (by DOI) and of the citation context (the passage where A cites B) can a
Node-only reader recover from PDFs without GROBID, and from the publisher XML the library already holds?
Read `report.md` (limits first). Raw numbers: `report.json`.

Inputs (read only): the library copy `/tmp/rag-ws/test` (40 sources), the cached text blocks of
`../pdf-eval/cache/{pdfjs,liteparse}/<sourceId>.json`, and the GROBID TEI / JATS / Elsevier assets of that library.
Nothing under `~/gs-demo` is touched. Only reference strings go to Crossref (user agent `gentle-science research harness`,
at most 1 request/second, 25 entries per paper).

| file | role |
| --- | --- |
| `refs.mjs` | normal forms, library reader, GROBID / JATS / Elsevier reference + context readers, entry↔reference matching |
| `split.mjs` | reference section location and entry splitting (numbered and author-year) from text blocks |
| `contexts.mjs` | in-text markers, linking to entries, sentence + previous sentence, comparison with the gold contexts |
| `crossref.mjs` | polite, cached, resume-safe Crossref lookup and the acceptance rule |
| `run.mjs` | runs steps 1-5 and writes `report.json` |
| `report.mjs` | writes `report.md`; its last section applies printed rules to the numbers |
| `coupling.mjs` | bibliographic coupling between the library's papers from the cached references (no network): `node coupling.mjs` → `coupling-report.md`, `coupling.json` |
| `*.test.mjs` | `node --test` for the pure functions |

```
cd experiments/ref-eval
node --test                 # unit tests (no network)
node run.mjs                # full run; ~600 Crossref requests at 1/s, ~15 min; answers cached in cache/crossref/
node run.mjs --offline      # replay the cache, no network
node report.mjs             # report.json -> report.md
```

`cache/` is git-ignored. `cache/live-stats.json` holds the request counts of the live runs (kept by hand after the
first live run was overwritten by an `--offline` replay; a live `run.mjs` writes it itself).
