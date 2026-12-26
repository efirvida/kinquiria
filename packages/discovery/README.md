# @kinquiria/discovery

Searching the literature in external databases and getting full texts. Every request goes through an
injected HTTP client, so the package is tested with recorded answers and never reaches the network by
itself.

## Main modules

| Module | What it holds |
| --- | --- |
| `src/query.ts`, `src/dialect.ts` | The query language (`parseQuery`) and its translation into what each provider accepts, with a note of what was lost. |
| `src/connector.ts` | The `Connector` interface: one provider's search, paging and limits. |
| `src/providers.ts`, `src/providers-more.ts` | The connectors: Crossref, OpenAlex, arXiv, IEEE Xplore, PubMed, Scopus, Semantic Scholar, Web of Science. |
| `src/discover.ts` | A discovery run over several providers, with deduplication and a coverage report that includes failures. |
| `src/http.ts`, `src/host-limit.ts`, `src/paging.ts` | The HTTP clients (`fetchHttp`, `recordedHttp`, `refusingHttp`), rate limits per host, paging. |
| `src/credentials.ts` | The file of provider keys, its permissions, and the fixed list of accepted names. |
| `src/acquire.ts`, `src/acquire-sources.ts`, `src/landing.ts`, `src/publisher-profile.ts` | Getting a full text from open-access sources and publishers, and saying why when it fails. |
| `src/lookup.ts`, `src/orcid.ts`, `src/ror.ts`, `src/grobid.ts` | Looking a work up by DOI or title; ORCID and ROR; a GROBID client for references. |

## Entry point

`@kinquiria/discovery` (`src/index.ts`).

## Tests

```sh
pnpm --filter @kinquiria/discovery test
```

The tests use recorded answers (`*.fixture.xml`, `recordedHttp`). Nothing in them calls a real provider.

## Read next

- [Adding a literature provider](../../docs/guides/adding-a-literature-provider.md)
- [Environment variables: literature providers](../../docs/reference/environment-variables.md#literature-providers)
