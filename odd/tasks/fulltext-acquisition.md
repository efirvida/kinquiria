# Lawful full-text acquisition (ADR-0010 decisions 4 to 7), informed by the findpapers review
Objective: for one work, fetch the best open full text, validate it by its bytes and store it by hash, reporting every attempt.
Branch: `feat/discovery-fulltext-acquisition`.

## What the reference does (read, not copied) and what this does differently
Reference chain (`findpapers/runners/download_runner.py:419-504`): metadata `pdf_url`, then the DOI landing page and its `citation_pdf_url`, then ~17 publisher URL patterns (`:234-310`). It accepts a file on `Content-Type: application/pdf` alone, no magic bytes (`:454-464`), treats an existing same-name file as success (`:425-429`), has no retries, and stores no HTML/JATS/TeX. It uses Chrome TLS impersonation to pass bot defences (`web_scraping.py:314-348`).
- **Here:** metadata addresses, arXiv, Unpaywall (needs `GENTLE_SCIENCE_MAILTO`; otherwise recorded as skipped), Europe PMC (open-access JATS), and the `citation_pdf_url` of the DOI landing page. Honest client, no impersonation, no publisher-pattern guessing, no shadow libraries.
- Accepted by content: a PDF must start `%PDF-` (a PDF with the wrong content-type is kept; HTML with a PDF content-type is rejected), JATS must be an `<article>`; a landing page or login wall is never stored. Size capped at 50 MiB. Non-http(s) addresses are skipped, so a metadata field cannot point at a local file.
- Stored with `storeAsset`: idempotent by hash (`created: false` on repeat), not by file name.
- `getBytes` is added to `HttpClient` (optional); `recordedHttp` and `fetchHttp` implement it.

## Not done
Wiring the result into an `AssetRecord` on a version (needs `attachVersion`), a Pi tool, the extracted text as a second asset, TeX source from arXiv, retries and spacing for this path, PMC beyond Europe PMC. **No live request was made**; Unpaywall and Europe PMC response shapes are from my knowledge of their documentation.

## Log
- **RED**, container: `src/acquire.test.ts(7,10): error TS2305: Module './index.js' has no exported member 'acquireFullText'`.
- Two tests of mine were wrong (a count of blobs in a shared directory; the refused budget request is not an attempt); fixed in the tests.
- The container had no network during this unit (`pnpm` timed out fetching); tests ran with `tsc` and `node --test` directly. A stray container from the timed-out run was stopped.
- **GREEN**, container: discovery 61/61; core 121, ledger 170, compute 13, library 282, writing 36, harness 99, cli 19; lint 4 warnings and 2 infos.
