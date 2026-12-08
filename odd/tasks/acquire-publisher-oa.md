# Publisher open-access APIs in acquisition (from the owner's sciwriter-ai download strategies)
Objective: take two lawful, keyed sources the owner's earlier project used, and leave out what ADR-0010 excludes.
Branch: `feat/acquire-publisher-oa`.

## What the owner's `pdf_fetcher.py` does (read, not copied)
Chain: Elsevier OA (ScienceDirect Article Retrieval, `view=FULL`, `originalText` only for open-access articles), SpringerNature OA (`openaccess/json?q=doi:`, `fullTextHtml`), publisher URL patterns, **Sci-Hub mirrors by DOI then title**, arXiv, Unpaywall, DOI-page `citation_pdf_url`.
- **Taken:** the Elsevier and SpringerNature open-access APIs (keyed; only content flagged open access is stored; keys stay out of recorded URLs and results).
- **Not taken: Sci-Hub.** It serves paywalled copies without the rights-holders' permission; ADR-0010 decision 5 limits acquisition to lawful open locations and files the user already holds. Nothing in this repository reaches it, and a mirror list is not added as configuration either.
- Already covered here: arXiv, Unpaywall, DOI-page PDF meta tag, Europe PMC.

## Specs
- `acquireFullText({credentials})`: Elsevier with `SCOPUS_API_KEY` (the Elsevier key) in `X-ELS-APIKey`; stored as `text/plain` only if `coredata.openaccess` says open access and `originalText` is non-empty (a paywalled article returns metadata and nothing is stored). SpringerNature with the new credential `SPRINGER_OA_API_KEY` as a request parameter that is not recorded; stored as HTML. Without a key each is `skipped`; no record is `no_location`.
- Library: a `plain-text@1` extractor (paragraph blocks), so Elsevier text gets a derived text asset like the others.
- `acquireForSource` resolves keys from the environment and the credentials file.

## Not done
No live request; the response shapes are from the owner's client code and my reading of the APIs. The owner's TF-IDF keyword extractor, keyword-driven query generation and LLM-based reference selection are candidates for later units (the first is deterministic and fits ADR-0011).

## Log
- **RED**: `'credentials' does not exist in type ...` and `AttemptSource has no overlap with "elsevier"`.
- **GREEN**, container: library 302, discovery 82, harness 155; lint 4 warnings and 2 infos (whole repo).

## Update (T4.8)
The chain is now a declared list of sources in `packages/discovery/src/acquire-sources.ts`; Elsevier and SpringerNature keep their place (before OpenAlex's copies and the DOI landing page). See `more-oa-locations.md`, section T4.8.
