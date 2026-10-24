# Candidates for further reading, and accepting one (ADR-0010 decision 8)
Objective: following references produces candidates; a person decides which become sources.
Branch: `feat/accept-candidates` (on top of `feat/enrich-references`).

## Specs
- `crossrefReferences` keeps the DOI in the raw text (appended as `doi:...` when the publisher deposited free text without it), because a pending reference keeps only its text and the DOI is what lets it be followed.
- `listCandidates`: pending references with a DOI, once each, excluding DOIs that are already sources; counts the references with no identifier (`withoutIdentifier`) instead of listing them. Read-only.
- `acceptCandidate({doi, requestBudget 1..3})`: refuses without a person; a DOI that is already a source, or that Crossref does not know, or a failed lookup, changes nothing and does not ask. Otherwise it shows the person the title, authors and how many references led there, says that being cited does not make it relevant, and only on a yes admits it through `ingestProviderJson` and `admitImport`, attributed to `agent:harness`. Connecting the citing source afterwards is `library_enrich_references` again (tested: the edge appears).
- Tools `library_candidates` (read-only) and `library_accept_candidate`; manifests `lit.candidates`, `lit.accept`.

## Recursion
Depth is the agent's loop and the person's decisions, not a hidden crawl: enrich a source, list candidates, accept some, enrich those. Every network step has its own budget. The skill `literature-review` step 5 should say so (not yet edited).

## Not done
Choosing candidates by relevance (a model or the person); OpenAlex as a second route for empty Crossref deposits; ORCID, ROR and affiliations. **No live request.**

## Log
- **RED**: `no exported member 'acceptCandidate'` and `'listCandidates'`.
- **GREEN** on the first run, container: discovery 78, harness 155; lint 4 warnings and 2 infos after replacing a non-optional chain.
