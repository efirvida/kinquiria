# Adding a literature provider

A provider is a database of papers that Search can query: OpenAlex, Crossref, arXiv, Semantic Scholar,
PubMed, IEEE Xplore, Scopus, Web of Science. Each one is a **connector**: an object that turns the
application's query into the provider's requests and says how to read the answer. A connector makes no
request itself; the run does, through an HTTP client that is injected, so a connector is tested with recorded
responses.

This guide follows `semanticScholar` in `packages/discovery/src/providers-more.ts`.

## How a search flows

1. A person writes a query. `parseQuery` (`packages/discovery/src/query.ts`) turns it into a typed tree
   (terms, phrases, fields, AND, OR, NOT).
2. `runDiscovery` (`src/discover.ts`) asks each chosen connector to `translate` the tree, sends the requests
   within a budget and a rate limit, follows pages, and keeps the payloads with a **coverage** record per
   provider: what was asked, how many came, what failed.
3. The payload goes to the library's ingestion (`@kinquiria/library`), where a **reader** maps the
   provider's fields to the library's. A result enters a library only through that one path.

So a provider has two halves: the connector (how to ask) and the reader (how to understand the answer).

## 1. Write the connector

Implement `Connector` (`packages/discovery/src/connector.ts`):

```ts
export function semanticScholar(): Connector {
  return {
    id: "semanticscholar",
    version: "semanticscholar-connector@1",
    minIntervalMs: 1100,                          // from the provider's published rate limit
    optionalAuth: ["SEMANTIC_SCHOLAR_API_KEY"],   // or `auth: [...]` when a key is required
    translate(query, options) {
      if (hasField(query))
        return { status: "unsupported_query", reason: "semanticscholar connector does not translate fielded terms" };
      return build(query, s2Dialect, (rendered) => {
        const url = new URL("https://api.semanticscholar.org/graph/v1/paper/search/bulk");
        url.searchParams.set("query", rendered);
        return url.toString();
      });
    },
    nextPage(body, request) { /* the next URL, or undefined */ },
    count: (body) => countJson(body, (value) => value.data),
    total: (body) => statedTotal(body, (value) => value.total),
    authorize: (url, credentials) => ({ url, headers: { "x-api-key": credentials.SEMANTIC_SCHOLAR_API_KEY } }),
  };
}
```

Rules that the existing connectors keep:

- **Do not approximate.** If part of the query cannot be expressed, return `unsupported_query` with the
  reason. The person sees it; a silently weaker search would be reported as complete.
- **No secret in a URL that is recorded.** `translate` returns URLs without the key. `authorize` adds the key
  as a header, or as a parameter that exists only on the wire.
- **`total` is what the provider states**, or `undefined`. Never a guess, never `0` for "unknown".
- A `Dialect` (`src/dialect.ts`) describes the provider's boolean syntax; `build` renders the tree with it.
- Set `verifiedLive` to a date only after a run against the real service.

Export the factory from `packages/discovery/src/index.ts`.

## 2. Declare the credential, if there is one

Add the name to `CREDENTIAL_NAMES` in `packages/discovery/src/credentials.ts`. Only names on that list can be
stored or read. The same name is listed in `SOURCE_CREDENTIALS`
(`packages/workbench-server/src/library-methods.ts`) and gets a row in Settings › Sources
(`packages/workbench-app/src/renderer/views/settings/Library.tsx`), following the mockup
`docs/design/mockups/settings-sources.html`.

A key is read from the environment variable of the same name or from the credentials file. It is never
written to a record, a coverage entry, a log or an error.

## 3. Teach the library to read the answer

In `packages/library/src/`:

- add the provider's name to `PROVIDER` in `adapters.ts`;
- add a reader to `READERS` in `provider-adapters.ts`: where the items are in the payload, and a mapper from
  one item to the library's fields (title, authors, year, DOI, venue, abstract, identifiers).

```ts
semanticscholar: {
  items: (v) => (Array.isArray(obj(v).data) ? (obj(v).data as unknown[]) : undefined),
  missing: "payload has no data array",
  map: semanticScholar,
},
```

Map only what the provider says. A field it does not give stays absent.

## 4. Register it

| Where | What |
| --- | --- |
| `packages/workbench-server/src/discover.ts`, `PROVIDERS` | The name a person sees, one line on what it covers, and the factory. This is the list Search shows. |
| `packages/harness/src/discovery-tools.ts`, `FACTORIES` | The same connector for the agent's search tools. |

## 5. Test with recorded responses

No test reaches the network. Record one real response, remove anything personal, keep it small, and replay
it with `recordedHttp` (`packages/discovery/src/http.ts`), which answers by host and path.

- `packages/discovery/src/providers.test.ts`: translation of queries (including an unsupported one), paging,
  counts, and that no recorded URL carries a key.
- `packages/library/src/`: the reader over the recorded payload, and that importing it twice adds nothing.

```sh
pnpm --filter @kinquiria/discovery test
pnpm --filter @kinquiria/library test
```

## 6. Check it against the real service

Run the application (`pnpm ui`), enter the key in Settings › Sources if one is needed, and search. The
coverage line of the provider must say what it returned. Only then set `verifiedLive`.

## Full texts are a different path

Downloading the PDF of a paper is not part of a connector. It is in
`packages/discovery/src/acquire.ts` and `acquire-sources.ts` (the open-access sources, tried in order, every
attempt recorded), with publisher-specific rules as data in `packages/harness/publisher-profiles/*.yaml`
(format: `packages/harness/schemas/publisher-profile.md`). A robot check is reported as blocked; it is never
bypassed.
