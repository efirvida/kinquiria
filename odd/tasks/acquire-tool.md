# PDF text extractor and the acquire-and-attach tool (ADR-0010)
Objective: one Pi tool takes a library source, fetches its open full text and attaches it with extracted text, for HTML/JATS/PDF.
Branch: `feat/harness-acquire-tool`.

## Specs
- **S1** `TextExtractor.extract` may be asynchronous; `extractTextAsync` runs it; the synchronous `extractText` reports an asynchronous extractor instead of running it. `registerTextExtractor` returns a function that restores what it replaced (so a scoped registration cannot leak). `attachFullText` uses the async path.
- **S2** `extractPdfText` (harness, `pdf-poppler@1`): `%PDF-` check, 20 MiB, 100 pages, 2 MiB text, Poppler from fixed paths with the bytes on stdin; one `page` block per non-empty page (`section: "page N"`), layout kept; a PDF with no text layer says so (a scan would need OCR). `registerPdfExtractor` is scoped to one acquisition.
- **S3** `acquireForSource({workspace, libraryRoot, sourceId, versionKind?, requestBudget})`: reads the source's DOI or arXiv id from the library and refuses a source with neither (no lookup by title); requestBudget 1 to 30; asks `acquireFullText`; attaches via `attachFullText` only if bytes were stored; finding nothing changes nothing. Returns attempts, ids and statuses, never the content.
- **S4** Tool `discovery_acquire_fulltext` (`openWorldHint`, inactive until described) and manifest `doc.fetch`.

## Not done
No live request. A scanned PDF is attached with `text: not_extracted`; OCR is a separate decision. `versionKind` defaults to `publication` and is not detected. An entry with no identifier goes to the library's pending list (ADR-0005), so it cannot be acquired until resolved.

## Log
- **RED**: library `registerTextExtractor` returned nothing (`restore is not a function`); harness `Module './index.js' has no exported member 'acquireForSource'`.
- Two test mistakes of mine fixed: a bib entry with no identifier is pending, not a source; one unused import.
- **GREEN**, container: library 289, harness 109, discovery 61, core 121, ledger 170, compute 13, writing 36, cli 19; lint 4 warnings and 2 infos.
- **Observed on Pi 1.4.0 without a model**: `discovery_acquire_fulltext` registers inactive (1365 B); startup declares `capability_search` (463 B) and `capability_describe` (321 B).
