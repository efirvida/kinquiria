# First live run against real services (2026-10-24)
Authorization: the owner authorized live runs against free, key-free providers with small budgets. Constraints kept: no API key used, none of the keyed providers asked, no contact email sent to any service (so Unpaywall was not asked), temporary directories, honest `User-Agent`, built-in request spacing and retries. Roughly 30 HTTP requests in total over three runs (OpenAlex, Crossref, arXiv, Semantic Scholar, NCBI E-utilities, ORCID public API, arxiv.org PDF).

## What was observed to work
Search (5 providers, `limit: 5`, 7 requests) -> import (24 records) -> enrich references (Crossref) -> candidates -> acquire full text (a real arXiv PDF) -> text extraction (Poppler, 25 blocks) -> retrieval -> bibliometrics and keyword candidates, in 9 seconds on the merged `main`:
- Every adapter read the real answers with 0 problems; PubMed reports 4, Semantic Scholar 5; the library holds 19 sources from 24 records (cross-provider deduplication by identifier), 57 authors.
- References: 25 deposited for one work, 25 pending as candidates, 0 edges (none was in the library); candidate DOIs are whole.
- Retrieval hits are about 395 characters with a `char=` locator into the stored text, in reading order.
- ORCID: the public test iD returns its record (display name, other names, two employments).
- Bibliometrics on the live library: 18 years counted and 1 missing; institutions 22 counted and 36 missing; countries the same. The denominators are real: most authorships carried no affiliation.

## Defects this run found (all fixed and merged, each re-verified live)
1. PubMed `returned: 0` for 4 real articles (#135). 2. Semantic Scholar returned 276 records for `limit: 5` (#135). 3. One 276-entry import made a 2.4 MB journal file and broke every library tool through the 2 MiB guard (#133). 4. Candidate DOIs with parentheses were truncated (#134). 5. Retrieval hits were whole pages with interleaved columns (#134). See `live-fixes-*.md`.

## Not observed
Any keyed provider (IEEE, Scopus, Web of Science, SpringerNature and Elsevier open access); Unpaywall (needs a contact email, not sent); Europe PMC and the DOI-page route (arXiv answered first); a model driving these tools against the live data; a person answering a Pi dialog; a subagent runtime. Provider response shapes for the keyed services remain from their documentation. Crossref and ORCID rate limits were not stressed.
