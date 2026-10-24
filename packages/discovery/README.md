# @gentle-science/discovery

Literature discovery connectors (ADR-0008, ADR-0010). A typed boolean query, one client per provider behind an injectable HTTP interface, and a coverage record per run.

```ts
import { crossref, fetchHttp, openalex, parseQuery, runDiscovery } from "@gentle-science/discovery";
import { ingestProviderJson } from "@gentle-science/library";

const run = await runDiscovery({
  query: parseQuery('"finite element" AND (mesh OR grid) NOT linear'),
  connectors: [openalex(), crossref()],
  http: fetchHttp(),              // tests pass recordedHttp({...}) instead
  options: { limit: 25, yearFrom: 2015 },
});
// run.coverage says per provider: ok, failed, rate_limited, unsupported_query, unavailable, budget_exhausted.
// run.exhaustive is always false. Empty results are not evidence of absence.
for (const payload of run.payloads) ingestProviderJson(payload.text, { provider: payload.provider as "openalex" | "crossref" });
```

- Providers now: OpenAlex (boolean passes through), Crossref (only AND of plain terms and phrases; anything else is `unsupported_query`, never approximated). A connector that needs credentials (`auth`) is `unavailable` until they are supplied; values are never recorded.
- Results enter the library only through its ingestion path; discovery creates no evidence link and no claim support.
- `budgeted(client, n)` bounds requests; a run stopped by it says `budget_exhausted`.
- No live request is made by the tests.
