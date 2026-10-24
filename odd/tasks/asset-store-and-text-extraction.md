# Content-addressed asset store and text extractors (ADR-0010 decisions 4 and 6)
Objective: full text in any supported format is stored by hash and turned into text with block ranges, or refused with a reason.
Branch: `feat/library-asset-store` from `351f45d`.

## Specs
- **S1 — Store.** `storeAsset(root, bytes)` writes under `library/blobs/<hh>/<hex>`; idempotent; atomic via a temporary name; limit 50 MiB. `readAsset` refuses a missing blob and a blob whose bytes no longer match the hash. A reference that is not `sha256:<64 hex>` is refused before any path is built.
- **S2 — Media type from content.** `detectMediaType`: PDF, HTML, JATS (XML only when the root is `<article>`), TeX, plain text, else `other`. `ASSET_MEDIA_TYPE.text` (`text/plain`) is added, an additive change.
- **S3 — Extractors.** `extractText(mediaType, bytes)` returns text, a `textHash`, the extractor id and blocks (`title`, `abstract`, `heading`, `paragraph`) with `section` path and a range such that `text.slice(start, end) === block.text`. Built in: `html-text@1` (drops script, style, nav, head; decodes entities), `jats-text@1` (title, abstract, sections; reference list and figures left out). `registerTextExtractor` adds one (the PDF extractor in the harness is the next user). No dependency added.
- **S4 — Refusal.** No extractor, or unreadable bytes, gives `not_extracted` with the reason.

## Decision recorded
Evidence in HTML/JATS text is addressed by character range (RFC 5147) over the stored extracted text, with the extractor id, because the locator contract (ADR-0006) has no fragment syntax for HTML or XML. A new fragment spec would be a contract change; it is left to the owner. The extracted text becomes an `AssetRecord` of media type `text/plain` in the next unit (wiring into admission).

## Not done here
Wiring into admission and `AssetRecord` (`text: not_extracted`, license), network fetch, PDF through this interface, TeX and plain-text extractors.

## Log
- **RED**, container, `cd packages/library && pnpm test` with only the tests: `src/assets.test.ts(8,3): error TS2305: Module './index.js' has no exported member 'detectMediaType'` (13 errors).
- **GREEN**, container: library 231/231 (was 209); core 121, ledger 170, compute 13, harness 74, writing 36, cli 19; typecheck clean; lint 4 warnings and 2 infos after fixing a new template-literal info in my test.
