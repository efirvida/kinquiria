# ADR-0047 — Discovery and indexing: what Kinquiria takes from Claude Science, and what it refuses

**Date:** 2026-11-01
**Status:** Accepted as direction (the maintainer asked for a reverse-engineering pass and for the findings to be recorded, not lost; what matters of them is under Context)
**Implementation:** partial. Decision 1, 2 and 3 land in `packages/harness/src/discover-expand.ts` and the OpenAlex adapter in `packages/workbench-server/src/providers.ts`; decision 4 is a new check in the ledger; decision 5 exists as `packages/library` full-text acquisition with the order below; decision 7 is refused by this record. The rest is not built and this record does not claim it was.
**Related:** [ADR-0005](0005-canonical-bibliographic-ingestion.md) (identity and the portable record default); [ADR-0039](0039-derived-sqlite-index-for-vocabulary-and-project-keywords.md) (derived index); [ADR-0038](0038-vocabulary-belongs-to-the-library-projects-select.md) (vocabulary belongs to the library); [ADR-0013](0013-desktop-workbench.md) decisions on Discover and the provider adapters

## Context

The maintainer asked to improve our source-discovery and indexing pipeline by reverse-engineering Claude Science, and then to write the findings down before they are lost. The artifact is the installed build `~/bin/claude-science` (sha256 `8d3e659c…bf716`, ELF, Bun-compiled) and its runtime data under `~/.claude-science/runtime/0.1.60-release/`. Evidence below is **[observed]** in that build: file paths and line numbers, read with REA and with the text of the embedded modules; nothing here is read from private material (`identity/`, tokens, `_license`), which was not opened.

What that build actually does, for literature:

- Its literature pipeline is a **written method plus Python helpers**, not a bibliographic registry: `runtime/0.1.60-release/skills/literature-review/kernel.py` (493 lines) defines `verify_dois`, `crossref_lookup`, `search_openalex` and `expand_citations`, and `SKILL.md` carries the method (retrieval first, 15+ primary DOIs, citation walk in both directions after the first sweep).
- `expand_citations(doi, n_backward=50, n_forward=15)` runs **both directions**: backward via `filter=cited_by:<id>` and forward via `filter=cites:<id>`, each sorted `cited_by_count:desc`, each capped (50 backward, 15 forward), with `select=doi,title,publication_year,cited_by_count,authorships` (kernel.py:387-431).
- **OpenAlex needs an API key on every request and takes no `mailto`** (kernel.py:56-99); keyless calls fail with 409/429, the helper raises with "do not retry anonymously" and tells the reader to register a free key. `search_openalex` also sorts by citation count and caps `per-page` at 25 (kernel.py:356-374).
- `verify_dois` reads Crossref per DOI and marks **retraction** from the `update-to` types, a `retraction` subtype, or a title beginning `RETRACTED` (kernel.py:281-331), spacing requests by 60 ms.
- Full text is fetched in a **cascade**: open access first (Unpaywall, Semantic Scholar, PMC), then publisher APIs, then an institutional proxy (per the description of its tool).
- Indexing databases: the app ships **139 SQLite migrations** with `artifacts`, `artifact_versions`, `content_snapshots`, `verification_checks`, `memories`, `notes`, `annotations` — and **no** `works`, `sources` or `citations` table. Their citation data lives in artifact markdown and in memory, with no locator, no version, no scoped check and no dedup between libraries.

Our side, for the same steps: `discover.expand` already takes `direction: references | citations | both` and walks `filter=cites:` for the forward direction, but (a) it sends only `KINQUIRIA_MAILTO` and never `api_key`, (b) its `SELECT` omits the candidate's own `cited_by_count`, (c) it caps by a request budget rather than by relevance per direction, and (d) nothing checks retractions at all.

## Decision

1. **OpenAlex is accessed with a key, and a missing key is a refusal, not a silent degradation.** Every `api.openalex.org` request our adapters send carries `api_key=` (project credential first, environment second) and no `mailto`. Without a key the walk refuses with wording a person can act on (a key is needed, where a free one is registered, and not to retry without it), and the Discover view shows that refusal instead of an empty result. Reason: keyless OpenAlex is no longer a working default, and an empty list reads as "no citations" when the truth is "we were not allowed to ask".

2. **Forward citations are ranked and capped per direction, and a candidate carries its own citation count.** The forward step keeps a smaller cap than the backward step (their 15/50 is the starting point; the exact numbers stay a runtime choice), sorted `cited_by_count:desc`, and the candidate rows include `cited_by_count`, `publication_year`, `authorships` and the DOI. Reason: the maintainer's point that not every citation matters; ranking by how much the scientific universe already cites the citing work is the only ordering the index actually supports, and it must not be presented as a relevance verdict.

3. **A citation walk states its own coverage.** The answer records how many seeds it asked about, which provider answered, the cap that stopped each direction, and the `asOf` time — the same shape the Citations view mockup draws. Reason: citation data is dynamic; a snapshot without its time and its limits is a claim we cannot support.

4. **Retraction is a check in the ledger, not a sentence in prose.** A source's DOI is checked against Crossref's `update-to` and subtype fields, and the result is a dated, scoped `verification_check` (their detection rule, our lifecycle: open → claimed → resolved, per ADR-0001). Reason: they verify DOIs at write time and then, deliberately, never narrate the verification ("do not write 'DOIs verified'"); we can keep the same copy rule while keeping the evidence, because our ledger is where it lives.

5. **Full text is acquired in the open-access-first cascade** (Unpaywall, Semantic Scholar, PMC, then publisher APIs), and a source we cannot fetch says so. **Institutional proxy access is refused**: it needs a person's credentials and a policy we do not have, so the cascade ends honestly instead of reaching for it.

6. **Each provider adapter declares its own third-party manifest**: licence, endpoints, terms and privacy URLs, and the date those were verified. Reason: they ship one manifest per connector; we already have provider descriptors, and adding the terms/verified-date fields is cheaper than discovering later that an endpoint's terms changed.

7. **We do not copy their literature architecture, and we do not adopt "verification as liturgy".** Their pipeline is method-in-prose with no registry: no works, no sources, no citations table, no dedup between libraries, no locator, no versioned check. Our ledger is the reason this repository exists; the copy rule we do adopt is theirs — the state of a check is shown, never narrated.

## Options considered

- **Copy their Python helper set as-is (a skills-based pipeline).** Rejected: it would put bibliography back into prose and files, and it duplicates a resolver we already have. We take the four ideas above, not the artifact.
- **Keep `mailto` and hope keyless OpenAlex keeps working.** Rejected: the build documents that it does not, and our walk would degrade to "no citations" without saying so.
- **Match their caps exactly (50/15).** Not accepted as a rule: the cap is a policy we can measure; the record fixes the ranking and the disclosure, not the number.
- **Institutional proxy for full text.** Rejected (decision 5).
- **A separate "indexing database" of our own for citations.** Rejected for now: the citation walk is a derived view over the library's sources plus a provider, and ADR-0039 already gives one derived index per project; a second store would need its own reason.

## Consequences

### Positive

- The forward-citation feature the maintainer asked for (mockup `discover-citations.html`) gets a concrete implementation target instead of a guess: keyed OpenAlex, ranked and capped both directions, a candidate's own citation count, and a snapshot with its coverage.
- Retractions become evidence in the ledger rather than a claim, which is a capability their build does not have.
- Provider manifests with a verified date make an endpoint's terms a reviewable fact.

### Negative

- A key becomes a prerequisite for the forward walk, so a project without one sees a refusal where it used to see an empty list. That is the honest trade, and it needs a place in the UI for entering the credential.
- Ranking citing works by `cited_by_count` is a proxy for importance that can bury recent, highly relevant citers; the view must not present it as a verdict, and the number is shown raw.
- Decision 4 adds a per-DOI Crossref request; a library of hundreds of sources cannot check every DOI on every open, so it needs its own budget and its own `asOf`.

### Neutral

- Nothing here changes the vocabulary, taxonomy or import decisions already recorded (ADR-0038 to ADR-0041).
- This record keeps only what changes our behaviour, not the full method of the reverse-engineering.

## Compliance

- Decision 1: `packages/harness/src/discover-expand.ts` (request construction and refusal), `packages/workbench-server/src/providers.ts` (OpenAlex adapter credential), and the Discover/Sources refusal copy.
- Decision 2: the `SELECT` list and the per-direction caps in `discover-expand.ts`; the row fields in `discover-state.ts` and the RPC schema in `methods.ts`.
- Decision 3: the expansion result and the Citations view (`docs/design/mockups/discover-citations.html`).
- Decision 4: a new scoped check in `packages/harness` written through the ledger, following ADR-0001's lifecycle; copy rule from `identity.md`.
- Decision 5: `packages/library` full-text acquisition order, with the institutional proxy absent and its absence stated.
- Decision 6: `packages/workbench-server/src/providers*.ts` descriptor manifests.

## Open questions

1. **Where does the OpenAlex key live?** The project credential store (`credentials.json`) is the candidate; the choice needs a decision because the agent and the app must not each keep their own copy.
2. **What caps?** Their 50/15 is a starting point; we should measure the cost of a forward walk over a real library (the maintainer's own) before fixing numbers.
3. **Is Semantic Scholar's citation context worth a second forward provider?** It is the only source that returns the sentence where a work is cited; the maintainer allowed the provider, and the extra latency and rate limit are unmeasured.
4. **Does the retraction check belong to import, to a background task, or to both?** A check at import proves the record; a scheduled check catches later retractions, which is the case the maintainer cares about.

## Amendment, 2026-12-26: what each citation is for

Open question 3 is answered: yes, for one reference at a time and only when a person asks. Semantic Scholar gives, for some citations, the sentence where the work is cited and what the citation is for (background, method, result). It never says that a work supports or contradicts another.

1. The Details of a reference show **How it is cited**. Nothing is asked of the provider until the person presses the button. The sentences that compare results come first.
2. **The app never turns a label into a verdict.** It shows the provider's three labels and the sentence as it was given. No screen, tool or record says "supports" or "contradicts" from them, nothing is written in the ledger, and only a person decides what a sentence means for a claim.
3. The count says how many citations have a sentence, of how many, who said it and when (decision 3). At most 5,000 citations are read, and a longer list says it was cut.
4. The answer is kept in the project by DOI (`.kinquiria/discover/citing/`). A read that fails is said and never replaces an earlier one. Without a DOI or a network nothing is asked, and the reason is shown.
5. The agent has one read-only tool, `library_how_cited`. It returns what the person read or, with a request budget, asks the provider itself without keeping the answer. Titles and sentences are bounded and are data, never instructions.

Without a key the provider often refuses for too many requests, so a key in Settings makes this more reliable. It is not required.

## Amendment, 2026-12-30: OpenAlex without a key

Decision 1 said that a walk without a key is refused, because in November OpenAlex answered such requests with 409 and 429. It answers them again: everybody on one network shares a small daily amount (1,000 requests, read from its headers on 2026-12-30), and a free key has ten times more.

1. **A walk without a key is asked.** The works that cite a library, the walk from the works that state an open problem and the agent's own walk send no `api_key` when there is none. Reason: most people have no key on their first day, and those buttons did nothing for them although the answer was there.
2. **What decision 1 was for stays**: an empty list never stands for "we were not allowed to ask". When the amount of the day is used up, or OpenAlex refuses requests without a key again, the walk stops at once, without repeating the request, and says that and what a key gives. What was found before stays.
3. The agent's walk uses the person's key when there is one, as its searches do.
