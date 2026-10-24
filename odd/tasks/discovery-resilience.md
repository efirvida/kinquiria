# Throttling, retries and key placement in discovery (from the findpapers review)
Objective: connectors respect each provider's published rate limit and survive transient failures, as the reference client does (`findpapers/connectors/connector_base.py:56-242`, per-connector `_MIN_REQUEST_INTERVAL`).
Branch: `feat/discovery-throttle-retry`.

## Specs
- **S1** `Connector.minIntervalMs`: arXiv 3000, Semantic Scholar 1100, PubMed 340, WoS 1000, IEEE 500, Scopus 500, OpenAlex 150, Crossref 100. `runDiscovery` waits out the remainder before a provider's next request; the first request never waits; one provider's wait is not carried to another.
- **S2** Retry up to three times on 429, 502, 503, 504 and on a thrown network error, with exponential backoff (1 s, 2 s, 4 s, capped at 30 s); `Retry-After` is honoured and capped at 30 s. 401/404 and other statuses are not retried. A retry is the same request: it is listed once in coverage. A spent request budget is not retried. A 429 that persists is `rate_limited`.
- **S3** `Clock` (`now`, `sleep`) is injectable; no test sleeps.
- **S4** IEEE sends the key as `apikey` and as `X-API-Key` (reference: `ieee.py:146-167`); Scopus asks for `view=STANDARD` (`scopus.py:405`).

## Findings from the review not yet applied (next units)
- Pagination: the reference pages to the requested maximum (arXiv 100 per page, IEEE 200, OpenAlex 200, Scopus `start`/`count`, WoS `page`); ours makes one request per provider.
- PubMed: the reference uses esearch then **efetch XML** (`pubmed.py:62`), not esummary; esummary has no abstract, so our PubMed records lack it.
- ~~Resolver: preprint and publication rule.~~ **Withdrawn after checking**: the resolver's title and author signals ignore the year, so the publication already goes pending against the preprint (characterization test `preprint-publication.test.ts`, years 2021 and 2024). My earlier claim that a rule was missing was wrong.

## Log
- **RED**, container: `src/resilience.test.ts(22,76): error TS2353: ... 'clock' does not exist in type ...` and `Property 'minIntervalMs' does not exist on type 'Connector'`.
- **GREEN**, container: discovery 50/50 (41 + 9).
- **Not observed**: any live provider's real limits.
