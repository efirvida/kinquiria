# PubMed through efetch (finding from the findpapers review)
Objective: PubMed records carry the abstract and keywords. The reference uses esearch then efetch XML (`findpapers/connectors/pubmed.py:62`); esummary, which we used, has no abstract.
Branch: `feat/pubmed-efetch`.

## Specs
- `ingestProviderXml` (new import format `provider-xml`, additive): reads a PubmedArticleSet: title (inline tags stripped), authors (`Family, Given` or collective name), year (first year of a MedlineDate range), journal, DOI (ELocationID or ArticleId), PMID, keywords, and the abstract with its section labels. A body that is not an article set, or an NCBI `ERROR`, is a problem with zero entries.
- The PubMed connector's follow-up is efetch (`retmode=xml&rettype=abstract`); `count` counts `PubmedArticle`; the esearch step is still not a payload. `searchProviders` ingests PubMed through the XML adapter.
- The esummary JSON reader stays for recorded older payloads.

## Not done
No live NCBI request; the XML fixture follows the documented efetch shape. MeSH headings and affiliations are not read.

## Log
- **RED**: `src/provider-adapters.test.ts(9,58): error TS2724: ... no exported member named 'ingestProviderXml'`.
- **GREEN**, container: library 291, discovery 61, harness 99 (this branch predates #110); lint 4 warnings and 2 infos.
