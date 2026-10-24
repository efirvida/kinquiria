# Enrich a source with the works it cites (ADR-0010 decisions 2 and 8)
Objective: connect a library source to its references from the database, so the reference tree has edges and the unresolved references become the candidates for further reading.
Branch: `feat/enrich-references`.

## Specs
- Discovery: `lookupCrossrefWork(doi, http)` (found, not_found, failed, invalid; a value that is not a DOI makes no request) and `crossrefReferences(work)` mapping each deposited reference to the extracted-reference shape, keeping the raw text; a bare reference still gets a text so nothing is dropped.
- Harness: `enrichReferences({workspace, libraryRoot, sourceId, requestBudget 1..5})` looks the source's DOI up at Crossref and admits the references through the library's existing `admitReferences` route: a reference that is already a source becomes a citation edge, every other stays pending with its raw text. **A reference never creates a source.** Idempotent (tested: edges, mentions and pending unchanged on a repeat). A deposit with no references reports `no_references_deposited` and says it is not evidence that the work cites nothing. A source without a DOI is refused: no lookup by title.
- Tool `library_enrich_references` (`openWorldHint`), manifest `doc.references_extract`.

## How this fits ADR-0010 decision 8
The pending references are the frontier. Reaching one does not make it relevant; accepting a candidate (fetching its metadata and admitting it as a source) is a separate, person-confirmed decision and is the next unit. Depth and budget are the caller's, one lookup per source per call.

## Not done
Accepting a candidate; ORCID, ROR and affiliations; abstracts and keywords from Crossref; the OpenAlex route for works whose deposit is empty. **No live Crossref request**; the response shape is from its documentation.

## Log
- **RED** (observed by removing the implementation): discovery `no exported member 'crossrefReferences'`; harness `no exported member 'enrichReferences'`.
- Two comma operators in my discovery test failed the linter; fixed.
- **GREEN**, container: discovery 77/77, harness 147/147; lint 4 warnings and 2 infos (whole repo).
