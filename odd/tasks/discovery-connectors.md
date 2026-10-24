# Discovery connectors in Node.js (ADR-0008 as amended)
Objective: search OpenAlex and Crossref from a typed boolean query with an injectable HTTP client, a request budget and a coverage record, and hand the payloads to the library's provider ingestion.
Branch: `feat/discovery-connectors`. New package `@gentle-science/discovery` (depends on `library` only; no external dependency; `pnpm-lock.yaml` gains the workspace importer).

## Specs
- **S1** `parseQuery`/`formatQuery`: terms, quoted phrases, `title:`/`abstract:`/`author:` prefixes, `AND`, `OR`, `NOT`, parentheses; NOT > AND > OR; adjacency is AND; operators upper-case; unreadable text throws `invalid query`.
- **S2** Connectors translate or refuse. OpenAlex passes the boolean string to `search` (fielded terms refused). Crossref accepts only AND of plain terms/phrases. A refused query is `unsupported_query` and makes no request.
- **S3** `runDiscovery` is sequential and never aborted by one provider: statuses `ok`, `failed` (HTTP error or thrown error), `rate_limited` (429), `unsupported_query`, `unavailable` (credential names missing, names only), `budget_exhausted`. `exhaustive: false` always.
- **S4** `budgeted`, `recordedHttp`, `fetchHttp`. Tests use only recorded responses.
- **S5** Payload text feeds `ingestProviderJson` unchanged (checked in a test).

## Not done
arXiv and Semantic Scholar (no library adapter yet), keyed providers, enrichment by identifier, ORCID/ROR/Unpaywall, recursive expansion, idempotent re-run against admitted state, the Pi tool and its manifest. **No live request was made**: `fetchHttp` is untested against a real provider.

## Log
- **RED**, container, with only the tests and an empty `index.ts`: `src/discover.test.ts(5,3): error TS2305: Module './index.js' has no exported member 'BudgetExceededError'`.
- **GREEN**, container: discovery 15/15; library 243, core 121, ledger 170, compute 13, harness 74, writing 36, cli 19; typecheck clean; lint 4 warnings and 2 infos.
