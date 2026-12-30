# ADR-0010 — Every entry to the library enriches against external databases, and full texts are acquired in the format they come in

**Date:** 2026-10-24
**Status:** Accepted (intent, 2026-12-10, acceptance review; decision 2 to build before the first version is released). History: Proposed (design intent only; nothing implemented or measured)
**Implementation (2026-10-24):** Partial: lawful full-text acquisition (`packages/discovery/src/acquire.ts`), asset store and attach (`packages/library/src/assets.ts`, `fulltext.ts`), tool `discovery_acquire_fulltext`. Not done: enrichment of every entry against databases, recursive expansion over the network. Nothing run live.
**Implementation (#190):** Folder import backend exists (`packages/library/src/folder-import.ts`, harness tool `library_import_folder`), and its interface in the Library, with progress, cancel, resume and a review of each file. Recursively imports workspace-confined PDFs through CSL ingestion and conservative admission, skips known content hashes, attaches files with version kind `other` (a user-held file, not an asserted publication/preprint), and extracts text for the existing derived retrieval index. Header/filename fallback uses explicit `admitWithoutIdentifier`; possible duplicates still stay pending. Unidentified notes and relative paths are retained in the CSL import payload, and the PDF asset records its relative origin. Crossref lookups have a shared budget (0 is offline); offline results degrade to header/filename. Live GROBID, network identification and the maintainer's PDFs have not been measured.
**Implementation (2026-12-10):** bounded expansion over the network is built (`packages/harness/src/discover-expand.ts`), which replaces "Not done: recursive expansion over the network"; enrichment exists only as the explicit tool `library_enrich_references` (`packages/harness/src/enrich-tool.ts`, Crossref); lawful access is built (`packages/discovery/src/acquire-sources.ts`). Decision 7 was not checked.
**Supersedes:** —
**Related:** [ARCHITECTURE.md, libraries](../../ARCHITECTURE.md#libraries); [ADR-0004](0004-local-first-scientific-extraction.md); [ADR-0005](0005-canonical-bibliographic-ingestion.md); [ADR-0007](0007-grounded-retrieval.md); [ADR-0008](0008-external-discovery-connector.md)

## Context

Today `packages/library` only parses what it is handed: it makes no network request, and provider JSON enters only as recorded responses. Two gaps follow.

1. **Enrichment is not a step.** A bare DOI, a title, or a `.bib` entry without abstract, identifiers or references stays as sparse as it arrived. ADR-0005 defines one normalize → resolve → admit pipeline but not a step that asks databases for what is missing. ADR-0008 describes discovery as another way in, so import and discovery overlap without a shared step.
2. **Nothing acquires full text, and nothing assumes it is a PDF.** `doc.fetch` (an address or a DOI becomes a stored file with its hash) is a single line of the first design and issue #30, scoped to PDF and tied to a parser. A paper that exists as HTML, JATS/XML, TeX source or an arXiv preprint without a PDF has no path to a processed text. ADR-0004 prefers JATS/TeX/MathML for mathematics but does not say how to obtain them.

Load-bearing constraints: identity is resolved before admission (ADR-0005); results carry provenance and declared coverage; an empty answer is not evidence of absence; access must be lawful and granted (ADR-0004, ADR-0008).

## Decision

1. **One path, two entries.** Import (BibTeX, RIS, CSL-JSON, extracted references) and discovery (ADR-0008 search, recursive expansion below) both end in the same sequence: normalize → **enrich** → resolve → admit. Neither bypasses it. ADR-0008 is the discovery entry; this ADR is the step they share.
2. **Enrichment always runs and is idempotent.** For each entry the pipeline queries the configured databases by the strongest identifier it has (DOI, arXiv id, OpenAlex id, PMID), and by title and authors only to *propose* candidates. It fills missing metadata, abstracts, identifiers, ORCID and affiliations (ADR-0011), and references. Fields from a database are assertions with provider, query, date and retained raw payload, never overwrites of what the user supplied. Disagreement is a visible conflict. Re-running changes nothing already recorded.
3. **Coverage is recorded per entry.** Which providers answered, failed or were rate-limited, and that the result is not exhaustive. A failed provider degrades the entry visibly; it does not abort the others and does not read as "no data".
4. **Full text is acquired as an Asset, by content hash, in the format found.** Supported kinds: PDF, HTML, JATS/XML, TeX source, plain text. The Asset records media type, origin URL, license where stated, retrieval date and `content_hash`. A different representation of the same work is a different Asset of one version, not a new Source.
5. **Lawful access only.** Sources of full text are open-access locations reported by databases (for example Unpaywall, arXiv, PubMed Central, publisher OA links) and files the user already holds. No circumvention of access controls and no shadow libraries. Credentials are named, never stored in records; a provider that needs a key is inactive until the user supplies it (ADR-0008). Each network operation needs a grant with a request budget (ADR-0008 §4).
6. **A format needs an extractor, or it is refused explicitly.** Each supported media type maps to one extractor that yields text with structural locators (ADR-0006) and a declared quality. An unsupported format is stored as an Asset with `text: not_extracted` and the reason; it is not silently dropped and not guessed at.
7. **Degraded is a state.** An entry with metadata only, abstract only, or an unextracted Asset is flagged with its reason, and retrieval (ADR-0007) reports it. "No full text found" is recorded with the providers asked.
8. **Recursive expansion is bounded and decided.** From sources a human or an agent accepted as relevant, a tool follows references (backward) and citations (forward) to produce *pending candidates*:
   - Inputs: the accepted set, direction, maximum depth, per-hop and total request budget.
   - Each hop goes through the shared path; duplicates of admitted Sources or of already-pending candidates are not re-added.
   - The frontier, depth, direction and budget used are recorded with the result; a run that stopped on a budget says so.
   - **Reaching a candidate is not relevance.** Acceptance is a separate recorded decision with its author; only accepted candidates seed the next round. Expansion creates no `EvidenceLink` and no claim support (ADR-0008 §7).
9. **The network is injectable.** All provider access goes through a client interface so tests use recorded responses and no test needs the network.

## Provider descriptors (2026-10-24, after reading findpapers)

Beyond identity, providers state facts about a work: open access and a PDF address, a retraction flag, a citation count, fields of study, subjects, language, funders, ISSN, source type, page count, and the DOIs it cites and that cite it. The shape of the maintainer's `findpapers` publication record is the model for which facts to keep, and its merge rules (lists are unioned, the larger number wins, the longer string wins) are the model for combining providers. What this project adds:
- Every value is an **assertion of one provider at one time** (`DescriptorRecord`: provider, import, date), appended and never rewritten, so a later answer does not erase an earlier one.
- The merged view is computed on read and **lists the disagreements** (language, ISSN, source type, open access, retraction) instead of silently picking one.
- A retraction flag is a provider's claim. It never writes a retraction event in the ledger; that stays a person's decision with a reason.
- A citation count is stored with its date, because it changes.
- Affiliation stays on the authorship (ADR-0011), not in this record.
Not copied from findpapers: acceptance of a file by content type alone, browser impersonation, publisher URL guessing and Sci-Hub.

## Options considered

### Option A — Keep import and discovery as separate pipelines

- **Pros:** no change to ADR-0005 or ADR-0008.
- **Cons:** two places to implement enrichment, provenance and coverage; they diverge.
- **Rejected because:** the overlap is the problem.

### Option B — Enrich only on explicit request

- **Pros:** fewer surprise requests.
- **Cons:** libraries stay sparse by default; every consumer must remember to ask.
- **Rejected because:** the maintainer's requirement is that ingestion always attempts it. The grant and budget already bound the cost, and a user can set the budget to zero.

### Option C — PDF only for full text

- **Pros:** one extractor; matches existing code.
- **Cons:** excludes HTML, JATS and TeX, which are often cleaner and carry structure and mathematics.
- **Rejected because:** ADR-0004 already prefers structured sources; the format set must be open to them.

### Option D — Fetch through any available mirror

- **Pros:** highest hit rate.
- **Cons:** legal and licensing exposure; unpredictable provenance.
- **Rejected because:** lawful access is a precondition, not a preference.

## Consequences

### Positive

- Import and discovery share identity, provenance and coverage rules.
- Text in several formats becomes retrievable (ADR-0007) with locators.
- Expansion is reproducible: the frontier and budget are in the record.

### Negative

- Every ingestion may issue network requests; budgets, rate limits and offline behaviour must be explicit.
- Provider licensing and API terms differ; some content cannot be retained.
- One extractor per format is a maintenance cost; HTML and JATS quality varies by publisher and is unmeasured.
- Recursive expansion can grow quickly; depth and budget limits will sometimes stop useful chains.

### Neutral

- Whether enrichment improves downstream results over manual curation is unmeasured.

## Acceptance (prospective, not executed)

- Enriching the same entry twice leaves canonical Sources, authorships, Assets and CitationEdges unchanged.
- One provider failing is recorded in coverage and the others still complete.
- A DOI whose database title conflicts with the supplied title stays pending.
- An HTML or JATS Asset yields text with locators; an unsupported format is stored with `text: not_extracted`.
- An expansion stopped by a budget reports the frontier left.

## Reconsideration triggers

Replace an extractor or provider when it fails the idempotency criterion or its terms change. Revisit decision 2 if the request volume proves unacceptable in real use.

## Compliance

Complies with ADR-0005 (single pipeline, no bypass), ADR-0004 (local-first, explicit grants), ADR-0006 (locators), ADR-0007 (degraded flag) and ADR-0008, which it narrows to the discovery entry. Changes the capability list of the first design: `doc.fetch` becomes format-aware and `lit.expand` gets bounds.

## Amendment: acceptance review (2026-12-10)

**Accepted.** Decision 2 (enrichment on every entry) was listed as waiting by ADR-0066 and is now built before the release.

**Changes to the decision, to build with decision 2:**
1. Until enrichment has run for an entry, the entry says "not enriched". A missing DOI, abstract or affiliation on such an entry is unknown, not absent.
2. Each enrichment records the database, the date and the fields it filled. It never replaces a person's edit (ADR-0057): the person's assertion stays on top.
3. The idempotency and budget-stop checks of this record become named tests. The Unpaywall and Europe PMC response shapes are verified once against the live services and the date is recorded.

Accepted here means the design intent is accepted (README of this folder). By the maintainer's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.

## Note 2026-12-23: enrichment by DOI is built

Built from the amendment of 2026-12-10: `packages/library/src/enrichments.ts` records each attempt, `library.enrich` asks about one reference and `library.enrichments.*` about a library, as a background task. Decisions, each reversible:

- **It runs when the person asks**, from the reference or from the Library's toolbar, not by itself on every new entry as decision 2 says. That part is still to build.
- **Only by DOI**: Crossref, then OpenAlex. A reference with no DOI is counted as skipped; the other identifiers and the search by title as a proposal are not built, and neither are ORCID, affiliations and references.
- **An attempt that failed leaves the entry "not enriched"**, with the reason and the date. An offline build refuses and records nothing, since nothing was asked.
- **The interface** is `library-enrichment.html`, a draft not yet reviewed by the maintainer.

Not done: the live check of Unpaywall and Europe PMC.

## Note 2026-12-24: retracted works are marked

Built with ADR-0020: one mark, `ui/RetractionMark.tsx`, in the Library, the reader, the manuscript (preview, window to insert a citation, details, completion) and the search of the application. A source's report reads "Retraction reported"; only what the person accepted reads "Retracted".

## Note 2026-12-24 (2): DOIs, and citation counts, for a whole library

Built: the steps *DOIs* and *Citation counts* of "Complete this library".

- **A reference with a PubMed or OpenAlex identifier** gets the DOI that source states for it.
- **A DOI found by title is only a proposal.** It waits in the reference, beside what both say, until the person confirms it, which writes it as an edit of theirs, or says it is another work, which is recorded and not proposed again. A proposal whose authors and year both differ is not made.
- **A folder import** lists the works a file could be, found by the title the PDF is headed with, and the person picks one or "Neither: keep it as a new work". The text of the file is never sent, only that title.
- **Citation counts** are read from OpenAlex by DOI, with the date they were read.

Not done: ORCID, affiliations and references; running by itself on every new entry; the live check of Unpaywall and Europe PMC.

## Note 2026-12-30: a new reference is completed by itself

Decision 2 is built as it was written, with these limits, each reversible:

- **Only what enters while the application is open.** Five seconds after the last change, the references that entered since the application was opened and have a DOI are asked about, once each, as the same background task a person starts. A library that was there before is not sent out for being opened: its references wait for *Complete*.
- **A person can turn it off**: *Complete new references automatically*, in Settings, Library and sources. It is on, since decision 2 says "always". Only the DOI is sent.
- **When nobody answers it stops at the first reference**, writes nothing about it, rests ten minutes and goes on by itself. One that a person stopped is not begun again by itself.
- **The authors are completed too** (ADR-0011 decision 6): the ORCID and the affiliations that Crossref or OpenAlex state for an author, when the entry has that author at that place, by the same name, and says neither. An ORCID with a wrong check digit is not kept. A shared ORCID only proposes that two authors are one person, as before.
- **References are not filled here.** What a work cites is read from its PDF, or brought when the agent is asked, with the passage or the database that says it.

Tried on 2026-12-30 with the real databases and four public DOIs: all completed in 3.5 s; 14 of 44 authors came with an ORCID, and two of the four works with affiliations.
