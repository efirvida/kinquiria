# Grounded retrieval as a tool (ADR-0007)
Objective: an agent can find passages in the full texts a library holds, with hits it can cite and verify, and with "no evidence" as an answer.
Branch: `feat/harness-retrieve-tool`.

## Specs
- `retrieveFromLibrary({workspace, libraryRoot, query, sourceIds?, limit?})`: for each source, takes the newest version that has a text asset, re-extracts the text from the original asset with the extractor (PDF included) and keeps it only if it reproduces the stored text asset's hash, builds the lexical index and retrieves. The library is the only record; the index is rebuilt each call. Read-only.
- Each hit: source, stored text asset (`textAssetId`), extractor, a valid `char=` locator into that stored text, the verbatim block, signals `["bm25"]`. No match: `no_evidence`. Sources without usable text: listed in `degraded`.
- Tool `library_retrieve` (read-only, inactive until described), manifest `lit.corpus_search` (the §10.3 name for search restricted to the selected bibliography).

## Not done
Embeddings or fusion (one signal only); a persisted index; reading a library the model names with no workspace (explicit by design). **Not observed:** a model using it.

## Log
- **RED**: `Module './index.js' has no exported member 'retrieveFromLibrary'`.
- Test fixture mistake of mine: `10.1/a` is not a valid DOI so the entries went pending; fixed with `10.1000/a`.
- **GREEN**, container: harness 126/126; lint 4 warnings and 2 infos.
