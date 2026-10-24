# Attach acquired full text to a work, with its extracted text (ADR-0010 decisions 4, 6, 7)
Objective: connect acquisition, the library and retrieval: the acquired bytes become an asset of a new version, and the text extracted from them a second asset that points back at the first.
Branch: `feat/library-attach-fulltext`.

## Specs
- **S1** `attachFullText({root, sourceId, versionKind, acquired, actor, ts})`: reads the acquired bytes back from the store (a missing or tampered blob is refused and nothing is written), extracts text if an extractor reads the media type, stores the text by hash, and calls `attachVersion` once with both assets. No extractor: the original alone is attached and `text` is `not_extracted` with the reason (for example `no extractor for application/pdf`).
- **S2** `AssetRecord` gains optional `derivedFrom` (the source asset's `byteHash`) and `extractor`; `derivedFrom` requires `extractor`. `attachVersion` gains `moreAssets` (additive) and returns `assetIds`.
- **S3** `CatalogState` gains `assets` (read from `library/assets`); `snapshot()` includes them only when there are any, so existing snapshots do not change.
- **S4** The returned `text` feeds `buildRetrievalIndex`; a hit's `textAssetId` equals the stored text asset's hash and its `char=` range slices that stored text to the hit text (tested end to end).
- Replaying the same acquisition is a replay, not a second version with duplicate assets.

## Not done
A Pi tool that runs acquire then attach; extracting PDF text (the harness has a PDF reader; registering it as the `application/pdf` extractor is the next unit); choosing `versionKind` automatically.

## Log
- **RED**, `tsc`: `Module './index.js' has no exported member 'attachFullText'` and `Property 'assets' does not exist on type 'CatalogState'`.
- **GREEN**: library 287/287 (282 + 5); core 121, ledger 171, compute 13, writing 36, cli 19 on the host; discovery 61 and harness 99 in the container (the host has no workspace link for `discovery`); lint 4 warnings and 2 infos after fixing an unsafe `?.` in my test.
