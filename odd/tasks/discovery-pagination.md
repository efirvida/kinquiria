# Pagination in discovery (from the findpapers review)
Objective: ask a provider for more than one page when more records were requested, as the reference client does, bounded by the request budget.
Branch: `feat/discovery-pagination`.

## Specs
- `Connector.nextPage(body, request)`: OpenAlex (`page`, `per-page` 200), Crossref (`offset`, `rows`), arXiv (`start`, `max_results`), Scopus (`start`, `count` 25), Web of Science (`page`, `limit` 50), IEEE (`start_record`, `max_records`), Semantic Scholar (continuation `token`). A short page, or no token, ends it. PubMed already receives up to its retmax in one esearch.
- `runDiscovery` asks for the next page only while fewer records than `options.limit` (default 25, at most 500) have been returned, so the default is still one request; the existing ceiling of 6 requests per connector and the shared request budget still apply; no page is asked twice.

## Not done
No live provider. Deep paging limits (Crossref offsets, Scopus entitlements) were not probed.

## Log
- **RED**, container: 6 failures (`scopus`, `wos`, `ieee` stopped after one page; Semantic Scholar did not follow its token).
- **GREEN**, container: discovery 71/71 (61 + 10); lint 4 warnings and 2 infos.
