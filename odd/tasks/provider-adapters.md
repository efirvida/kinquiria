# Adapters for further providers (ADR-0008, ADR-0010)
Objective: payloads from arXiv, Semantic Scholar, PubMed, IEEE Xplore, Scopus and Web of Science enter through the one ingestion path, like OpenAlex and Crossref already do.
Branch: `feat/library-provider-adapters`.

## Specs
- **S1** `PROVIDER` gains `arxiv`, `semanticscholar`, `pubmed`, `ieee`, `scopus`, `wos`. `ingestProviderJson` reads the five JSON ones (new module `provider-adapters.ts`); `ingestProviderAtom` reads arXiv's Atom feed. `IMPORT_FORMAT` gains `provider-atom` (additive; `ingest()` dispatches it).
- **S2** An unexpected body (an error object, HTML, a missing list) is a problem and zero entries, never an empty success; a provider that answered with zero records is `coverage.returned: 0` with no problem. Scopus' "Result set was empty" placeholder entry is not a record.
- **S3** Only declared values are read: title, authors in order, year, container, DOI, arXiv id, abstract, keywords, provider id, url.

## Not done
**No fixture is a live capture.** Shapes follow each provider's documentation as I know it and were not checked against a real response: these tests show the adapters do what they say on those shapes, not that a provider still answers this way. Connectors that fetch these payloads are the next unit.

## Log
- **RED**, container: `src/provider-adapters.test.ts(9,18): error TS2724: '"./adapters.js"' has no exported member named 'ingestProviderAtom'`.
- **GREEN**, container: library 282/282 (first run).
