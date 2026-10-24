# All scientific providers, with credentials that never leave their store
Objective: connectors for arXiv, Semantic Scholar, PubMed, IEEE Xplore, Scopus and Web of Science (beside OpenAlex and Crossref), usable with the owner's API keys, without a key ever reaching a record, a log, an error or the model.
Branch: `feat/discovery-providers-credentials` (on top of the library adapters, #104).

## Specs
- **S1 Credentials.** `CREDENTIAL_NAMES` (IEEE_XPLORE_API_KEY, NCBI_API_KEY, SCOPUS_API_KEY, SEMANTIC_SCHOLAR_API_KEY, WOS_API_KEY); `envCredentials`, `fileCredentials(path)` (JSON written atomically, file mode 600, directory 700; a file others can read is refused with a message that omits the value; unknown names in the file are ignored), `resolveCredentials` (first store wins; status shows the source and never the value), `redact`.
- **S2 Connectors.** `arxiv`, `semanticScholar` (optional key), `pubmed` (optional key; esearch then esummary), `ieee`, `scopus`, `wos` (keys required). One renderer (`dialect.ts`) translates the typed query to each syntax and refuses what a syntax cannot say (for example a negation with nothing to subtract from) instead of approximating. Limits are clamped to each provider's maximum.
- **S3 Secrets stay on the wire.** `translate` returns URLs without secrets; `authorize` adds a header or a parameter only when sending. Coverage records the unsigned URL; error text is redacted of the connector's own credential values (tested with a network error that echoes the signed URL).
- **S4 Run.** A connector missing a required credential is `unavailable` and makes no request; optional keys are used when present; a connector may ask for follow-up requests (at most 6 per connector per run) and mark a step as not a payload.

## Not done
**No connector was run against a live service.** Request shapes (endpoints, parameter names, header names, query syntax, limits) are from my knowledge of each provider's documentation and are unverified; the library adapters' fixtures are likewise not live captures. Each provider may differ in ways only a real, keyed request shows (Scopus entitlements, WoS plan limits, IEEE quotas, arXiv's request spacing). The tools that let an agent set a key and run a search are the next unit.

## Log
- **RED**, container, with the new modules removed: `src/credentials.test.ts(15,3): error TS2305: Module './index.js' has no exported member 'CREDENTIAL_NAMES'` (deviation: observed by stashing a finished implementation).
- A test file had a type error of mine (`as { requests }` needed `unknown`); fixed in the test.
- **GREEN**, container: discovery 41/41.
