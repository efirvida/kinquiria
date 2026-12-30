# ADR-0008 — External literature discovery enters only through the ingestion pipeline

**Date:** 2026-10-23
**Status:** Accepted (2026-12-10, acceptance review; connectors built; IEEE and Web of Science not verified live). History: Proposed (amended 2026-10-24: own Node.js connectors instead of a findpapers subprocess; amended 2026-11-24: the connectors are built, see Implementation). Acceptance checks listed below have not been run; Accepted waits for them.
**Implementation (amended 2026-11-24):** `packages/discovery/src`: typed query (`query.ts`); eight providers, OpenAlex and Crossref in `providers.ts`, arXiv, Semantic Scholar, PubMed, IEEE, Scopus and Web of Science in `providers-more.ts`; credentials (`credentials.ts`); per-host spacing (`host-limit.ts`), retries and pagination (`paging.ts`); `discover.ts`, which asks providers one after another and returns a `coverage` entry for each. Tests: `providers.test.ts`, `credentials.test.ts`, `discover.test.ts`, `resilience.test.ts`, `pagination.test.ts`, `live-fixes.test.ts`, among others. (Replaces "nothing implemented" and "no connector has been run".)
**Implementation (2026-12-10):** decision 2 is built for all eight providers, the keyed ones included (`providers-more.ts`), inactive without a key (`discover.ts`); decision 5 reaches the app (`packages/workbench-server/src/discover-state.ts`); the connector package writes nothing to a library or a ledger, and a person accepts candidates (`packages/harness/src/discover-store.ts`). Decisions 3, 4 and 6 were not checked in this review.
**Supersedes:** —
**Narrowed by:** [ADR-0010](0010-acquisition-and-enrichment.md) (discovery is one of two entries to the shared enrichment path)
**Related:** [ARCHITECTURE.md, libraries](../../ARCHITECTURE.md#libraries); [ADR-0004](0004-local-first-scientific-extraction.md); [ADR-0005](0005-canonical-bibliographic-ingestion.md); [ADR-0007](0007-grounded-retrieval.md)

## Context

`packages/library` imports BibTeX and extracts references but cannot discover literature. [findpapers](https://github.com/jonatasgrosman/findpapers) (MIT, Python 3.11+) offers boolean multi-database search (arXiv, Crossref, IEEE, OpenAlex, PubMed, Scopus, Semantic Scholar, WoS), cross-database deduplication, citation snowballing, similarity lookup and JSON/BibTeX/CSV export, per its README. Its coverage, correctness, rate-limit behaviour and API stability were **not** tested here. ADR-0005 requires that no connector bypass normalize → resolve → admit; provider gaps (e.g. zero references) must not read as "no citations".

## Decision

1. **Discovery is a connector, not an authority.** Results enter as pending candidates through the ADR-0005 pipeline. findpapers' own deduplication is advisory; the library resolver decides identity.
2. **Own connectors in TypeScript, no second language.** Each provider is a small client behind one interface (`search(query, options) → raw records`), with an injectable HTTP client so tests use recorded responses. Providers start with the free ones (OpenAlex, Crossref, arXiv, Semantic Scholar). Keyed providers (Scopus, IEEE, Web of Science, PubMed with an API key) are **planned with the same interface**: a connector declares the credential names it needs (`auth`, as in the capability manifest) and is inactive until the user supplies them through the host's credential mechanism; with no key it reports itself unavailable in the coverage record instead of failing the search. Keys are never written to records, logs or retained payloads. A boolean query is a small typed structure (terms, phrases, AND/OR/NOT, field, year range) that each connector translates to the provider's syntax and records as translated; a provider that cannot express part of it says so in the coverage record instead of approximating silently. findpapers is a reference for features and query semantics only; it is not run, bundled or depended on. Deduplication is the library resolver's (ADR-0005), not the connectors'.
3. **Provenance per record.** Store provider, query string, date, tool version and retained raw payload (where licensing allows). Snowball depth and direction are recorded as part of the query.
4. **Explicit grants.** Network access, API keys (names only, never values in records) and request budgets require a grant, like other external operations. Keys for Scopus/IEEE/WoS are user-supplied; their connectors are planned and activate only when a key is provided.
5. **Coverage is declared.** A search records which providers answered, which failed or were rate-limited, and that results are not exhaustive. Empty results are not evidence of absence.
6. **Retrieval handoff.** Admitted candidates become retrievable (ADR-0007) only for the text actually held; abstract-only records are flagged degraded.
7. **Discovery is not support.** A discovered or snowballed paper creates no `EvidenceLink` and no claim support.

## Options considered

### Option A — Own connectors in TypeScript (chosen, 2026-10-24)

- **Pros:** one language and one toolchain to maintain; the HTTP client is injectable, so everything is testable without the network; no Python runtime in the image or for users; provenance and coverage are ours.
- **Cons:** we implement query translation and pagination per provider and keep up with API changes; narrower initial coverage than findpapers' eight databases.
- **Originally rejected** on cost before a demonstrated need; the maintainer reversed that to avoid maintaining code in another language.

### Option B — findpapers as subprocess connector

- **Pros:** broad coverage, MIT, snowballing included.
- **Cons:** Python runtime dependency; unverified quality; upstream warns `main` is changing; a second language to pin and maintain.
- **Rejected because:** the maintenance cost of a second language outweighs the coverage, per the maintainer.

### Option C — Manual import only

- **Pros:** zero new risk.
- **Cons:** no discovery; manual `.bib` curation stays the only path.
- **Rejected because:** discovery and snowballing are the one observed gap with direct demand.

## Consequences

### Positive

- Discovery without weakening identity, provenance or the no-bypass rule.
- Replaceable per provider: the contract is the connector interface in, the pipeline out.

### Negative

- We maintain one connector per provider and its query translation.
- Provider licensing and API terms vary; some need paid keys.
- Dedup disagreements between providers must surface as conflicts through the resolver, adding review work.

### Neutral

- Quality advantage over manual search is unmeasured.

## Acceptance (prospective, not executed)

Acceptance checks listed below have not been run; Accepted waits for them.

- Re-running the same search does not increase canonical Sources, authorships or CitationEdges.
- A provider failure appears in the coverage record and does not abort the others silently.
- A candidate whose DOI conflicts with its title stays pending.

## Reconsideration triggers

Revisit Option B for a provider only if maintaining its connector costs more than wrapping an existing tool, or if a provider's terms forbid direct access. Add a provider when a recorded need exists, not for coverage alone.

## Compliance

Complies with ADR-0005 (single pipeline), ADR-0004 (local-first, explicit grants) and ADR-0001. Suggested milestone: after the CLI/Pi entry point and ADR-0007 retrieval.

## Amendment: acceptance review (2026-12-10)

**Accepted.** Decision 2's word "planned" for Scopus, IEEE and Web of Science is out of date: they exist.

**Changes to the decision, to build:**
1. The three acceptance examples (an idempotent second run, one provider failing without the others, a DOI and title that disagree staying pending) are each tied to a named test, and the record lists the three names. Until then they count as not run.
2. A connector that has only recorded-response tests says so: its coverage entry carries "not verified live" until a dated live run is recorded, as ADR-0047 asks of provider manifests. A person must not read a keyed provider's empty answer as "nothing exists".

**Built 2026-12-10.**
- The three examples and their tests: (1) a second identical run adds nothing: `packages/library/src/admission.test.ts`, "replays the same import without adding anything", and `references.test.ts`, "replays a reference import without adding a second mention or edge" (through BibTeX and extracted references, not through a discovery payload); (2) one provider failing: `packages/discovery/src/discover.test.ts`, "one provider failing is recorded and the others still complete" and "ADR-0008 acceptance 2: a provider failing is declared in coverage and stops no other"; (3) a DOI and a title that disagree: `packages/library/src/admission.test.ts`, "keeps a metadata conflict pending and writes no canonical entity".
- Every coverage entry carries `liveCheck`: `{ status: "verified_live", date }` or `{ status: "not_verified_live" }`, from the connector's `verifiedLive` (`packages/discovery/src/connector.ts`). It is kept with the run (`packages/harness/src/discover-store.ts`) and sent by `discover.run` (`packages/workbench-server/src/methods.ts`). The Discover screen says it in the row of the source, beside what it gave (`discover-search.html#cov-untried`, 2026-12-30).
- Dates, taken from the repository: OpenAlex, Crossref, arXiv, Semantic Scholar, PubMed and, with a real key, Scopus on 2026-10-24. IEEE and Web of Science have no recorded live run. This corrects the review, which said no keyed connector had been verified.

Accepted here means the design intent is accepted (README of this folder). By the maintainer's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.
