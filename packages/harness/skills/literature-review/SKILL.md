---
name: literature-review
description: Run a bibliographic search for a research question and bring the relevant works into the library with their full text, then draft claims with locators. Use when starting or extending a literature review, not for a single lookup.
---

# Literature review

A suggested path, not a state machine. **The ledger and the library record no position in this chain**: do not store "step 3 of 7" anywhere. To find out where things stand, ask the records (`ledger_drift`, `ledger_stale`, `library_reference_tree`, the pending list); to resume, start from what they say.

Enable a tool with `capability_describe` before you use it. Everything that reaches the network needs an explicit `requestBudget`.

1. **Say the question and write the query.** Keep the research question in the user's words. Turn it into one boolean query: `"finite element" AND (mesh OR grid) NOT linear`, with `title:`, `abstract:` or `author:` where useful. Terms that mean the same thing (an acronym and its expansion) go in with OR; do not assume the library knows they are the same.
2. **Search.** `discovery_search` with `savePath` so the run is kept. Read the coverage: a provider without its key, one that could not express the query, or one that was rate limited is *not* "no results". Results are a sample, not the literature. If keys are missing, ask the person to set them with `discovery_credentials`; never ask for a key in the conversation.
3. **Import.** `library_import_run` on the saved run. Duplicates and entries without an identifier stay pending; show them to the person and do not resolve them yourself.
4. **Choose what is relevant.** Relevance is the person's decision (or a reasoned proposal you mark as yours). Reaching a work through a search or a citation does not make it relevant, and it never supports a claim.
5. **Follow references if asked.** Depth is your loop and the person's decisions, not a hidden crawl. For a library source with a DOI: `library_enrich_references` connects it to the works it cites that are already in the library and leaves the rest pending; `library_candidates` lists those pending references that have a DOI, ranked by how many distinct library sources cite them (descending, then DOI ascending); this counts library sources, not relevance judgements. The person still chooses, and `library_accept_candidate` (which asks them) takes one in. Then enrich the new source, and so on. `library_reference_tree` shows what is stored. State the depth you are going to and the request budget for each network step; an empty reference list from the publisher is not "cites nothing". For sources whose Crossref deposit is empty and that have a PDF, use `library_extract_pdf_references`.
6. **Get the full text after discovery and import are finished.** Run `library_plan_acquisition` first to show the person what would be fetched, without network or writes. Then use `library_run_acquisition` with an explicit shared `requestBudget` and `maxSources`; it records attempts and can resume after a budget interruption. Sources with PDF/open-access evidence qualify, then arXiv; DOI-only sources are tried only with `includeUnknown`. Eligibility is not relevance: until a classifier exists, all library sources with this evidence qualify. For a single accepted source, `discovery_acquire_fulltext` still works and records the attempt. If nothing is found, say the source stays metadata-only; do not look for it elsewhere.
7. **Draft claims with locators.** `evidence_extract_claims` on selected pages. These are drafts: nothing is promoted and semantic support is not assessed.
8. **Verify, separately.** Launch the `verifier` agent with a bounded brief: the claims, their revisions, the files it may read. Do not give it your reasoning if you want a blind review, and say which you chose.
9. **Promote with a person.** `ledger_promote_draft` shows the person the claim, the evidence and the check; they confirm or decline. Record what the verifier said as what it said, per dimension and revision, with its limitations.

## Stop and report when
A provider or tool fails, a budget is spent, the person declines, or a step would need something you were not given. Report what was done, what was not, and what each unfinished item is waiting for. An empty or partial result is reported as partial.
