# ADR-0011 — Authors, institutions and keywords: deterministic normalization, proposals for the ambiguous, decisions by people

**Date:** 2026-10-24
**Status:** Accepted, partly implemented (2026-12-10, acceptance review). History: Proposed (design intent only; nothing implemented or measured)
**Implementation (2026-10-24; the later lines replace its "Not done"):** Partial: keyword normal forms (`packages/library/src/keywords.ts`), author merge proposals (`authors.ts`), reference tree (`reference-tree.ts`), read-only tools. Not done: ORCID or ROR lookups, affiliations, approving proposals, bibliometrics.
**Implementation (2026-12-30):** ORCID and affiliations are filled by enrichment (ADR-0010, note of this date); ORCID and ROR lookups are tools of the agent (`packages/discovery/src/orcid.ts`, `ror.ts`); proposals are approved in the application; keywords of a work with none are inferred (`packages/workbench-server/src/keyword-inference.ts`).
**Implementation (2026-12-10):** this replaces the "Not done" list of 2026-10-24. Built: affiliation on the authorship and the `approvedBy` rule (`packages/library/src/records.ts`), keyword variants as proposals (`packages/harness/src/keyword-variants.ts`), ORCID and ROR lookups (`packages/discovery/src/orcid.ts`, `ror.ts`), the reference tree (`reference-tree.ts`) and bibliometrics with denominators (`packages/library/src/bibliometrics.ts`). ADR-0066 listed ORCID and ROR lookups and the vocabulary agent as waiting although code exists; by the maintainer's decision of 2026-12-10 they stay and are part of the first version. Decisions 3 and 9 were not checked.
**Implementation (2026-12-24):** layer (b) of decision 1 is built: *Import a vocabulary…* reads a file the person chooses, SKOS (RDF/XML, Turtle, N-Triples) or a table (`packages/formats/src/vocabulary-file.ts`), and matches its subjects with the library's keywords by normal form (`packages/harness/src/vocabulary-matches.ts`). Two keywords that are names of one subject become a pair to review; a keyword that is another name of one subject becomes a suggestion to add that subject's name. The vocabulary is named as the origin, nothing is bound before a person accepts, and nothing is downloaded. The queue belongs to one library, the project's destination, so the vocabulary is matched with that one.
**Implementation (2026-12-24, authors):** decision 5 is built for the person: the group *People* of the review queue (`library.people.list`, `library.people.decide`). One suggestion holds every record of a name, since an author without an ORCID has a record in each work; coauthors are compared by name for the same reason. Different ORCIDs, two authors of one work and given names that differ in full rule a suggestion out. The authors a person joins count as one in Bibliometrics (`withPeople`), the names stay as printed, and the decision can be taken back (`undecided`).
**Supersedes:** —
**Related:** [ARCHITECTURE.md, libraries](../../ARCHITECTURE.md#libraries); [ADR-0005](0005-canonical-bibliographic-ingestion.md); [ADR-0009](0009-named-libraries-with-resolution-path.md); [ADR-0010](0010-acquisition-and-enrichment.md)

## Context

`packages/library` has the records: `AuthorRecord` (validated ORCID assertions and documented aliases), `AuthorshipRecord`, `KeywordLabelRecord`, `ConceptRecord` with explicit attributed equivalences. Almost nothing fills or queries them.

- "FEM", "finite element method" and "finite-element method" are three unrelated labels unless someone binds them by hand.
- Authors are stored with an ORCID only when the source declared one. Nothing asks ORCID or a provider, and there are no affiliations, institutions or countries.
- Citation edges exist but nothing walks them as a tree, and bibliometric questions (co-authorship, counts by institution, country or concept, trends) have no data to stand on.

ADR-0005 already fixes two rules this ADR keeps: the same name never implies the same person, and keyword equivalence is explicit, never implicit synonym expansion.

## Decision

### Keywords

1. **Layers, from certain to uncertain.** (a) *Deterministic normalization*: case, Unicode form, hyphen and punctuation, whitespace, singular and plural, word order where declared safe. Labels that normalize equal share a **normal form** and are grouped. (b) *Vocabulary-backed synonyms*: an external controlled vocabulary (for example OpenAlex concepts, MSC2020) proposes that two labels are one concept, with the vocabulary named as the origin. (c) *Everything else* is a **proposal** awaiting a recorded approval.
2. **Grouping by normal form is not a concept binding.** It is a derived index; the original labels stay. A `ConceptEquivalence` is still explicit and attributed (`approvedBy`). Layer (b) proposals are stored as pending with their origin and become equivalences only when approved by a named person or by a named policy the maintainer configured.
3. **Queries declare their expansion.** A keyword query says whether it uses normal forms only, approved concepts, or both, and reports which it used. No silent expansion.
4. **Inference of new keywords from abstract or full text is a later, non-deterministic capability.** When built (agent or skill), its output is a proposal with model, procedure and exposure recorded, never an equivalence or a declared keyword. Declared author keywords and inferred ones stay distinguishable.

   *Storage and counts (2026-10-30).* A keyword that no source declared lives in the project's append-only `keywords/assertions.jsonl` (`packages/harness/src/keyword-assertions.ts`), never in a source's metadata: each line records the label, its normal form, the qualified source refs it is attached to (none: a vocabulary keyword with no documents), who and when. `manual` is written by a person. `inferred` is written only when a person accepts a procedure's or model's proposal, and records that procedure or model, what it was shown (`exposure`) and the acceptor; it stays marked inferred. The Keywords view counts documents per origin (`extracted`, `inferred`, `manual`), each document once per origin. Nothing writes `inferred` yet: no inference capability exists, so its count is 0. A new manual keyword is refused (`duplicate_keyword`) when its normal form equals an existing keyword's normal form in scope, or the name or a form of an existing preferred term (a vocabulary concept); the refusal names the existing keyword and the preferred term that holds it.

   *Variants proposed by a model (2026-10-30).* Built: "Ask the agent for variants" (`keywords.variants.ask`) starts a background agent task that reads the sources of a keyword and, for each label of the library it finds to be the same concept, calls the tool `keywords_propose_variants` (`packages/harness/extensions/keyword-variants.js`, core in `keyword-variants.ts`). The tool writes a **pending proposal** of origin `agent` with the model (the session's own, not the agent's claim), the sentence of evidence, the packet read (`titles only` or `with abstract`), the sources that print each form and up to three example titles; it binds nothing, every label must be a keyword the library prints, and proposing a set already proposed returns the existing proposal. A decision model that judges a pair (`probeSameConcept`) asks in both label orders: outcomes that differ make the proposal `unstable`, an abstention `cannot-tell`, a stable `same_concept` a plain proposal with its decision; a stable `different` or `related_not_same` records nothing. The task takes its model from the route of the kind of work *Extraction* in Settings › Models (ADR-0013 decision 21), and from the conversation's route when that one has no model; nothing is pinned in the product. Not built: a decision-model port bound to a real model (only the fake in tests), the validation of the decision model, and a kind of work of its own (for example *Vocabulary proposals*), which needs a Settings mockup; until then *Extraction* is borrowed.

### Authors and institutions

5. **Resolution by layers.** (a) ORCID, validated, when present. (b) A provider's author identifier (for example OpenAlex), stored as an asserted alias with origin. (c) Similarity of name, coauthors and affiliation, which only **proposes** a merge. A merge of people is never made on name alone, and conflicting identifiers stay unresolved.
   *Note 2026-12-30.* (b) is built for OpenAlex. Its number is kept apart from the names of the person (`providerIds`), because it is not a name. OpenAlex joins and splits people by itself, so the number only proposes a merge, and only when the names agree and no ORCID says otherwise.
6. **ORCID lookup is an enrichment (ADR-0010).** The public record supplies name variants and employments for an ORCID already known. It is not used to *find* an author by name and accept the first hit.
7. **Affiliations belong to the authorship, not the person.** Each `AuthorshipRecord` (a person on one version) carries the affiliation as printed and, when resolved, an institution identifier, with a date. People change institutions; storing it on the person would rewrite the past.
8. **Institutions use ROR identifiers** when a resolution exists, with country and type taken from the ROR record as assertions with provenance. An unresolved affiliation string is kept as is and counted as unresolved.
9. **Provenance on every assertion**: provider, query, date, retained raw payload where licensing allows (ADR-0010 §2).

### Reference tree and bibliometrics

10. **Citation structure is stored as edges; trees and networks are views.** A tree of references or citations from a Source (depth, direction) is computed from `CitationEdge`; it is not stored. Expansion beyond what is stored is ADR-0010 §8.
11. **Bibliometrics comes last and stores nothing new.** Counts and networks by author, institution, country, concept and year are derived queries. Each reports its **denominator**: how many records were counted, how many lacked the field (no ORCID, unresolved affiliation, no references), and which providers were incomplete. A table without its denominator is not produced.

## Read-only dashboard data contract

`packages/library/src/dashboard.ts` derives the approved dashboard's data; the workbench RPC
adapter reads one explicitly selected library through the existing confined library service.
This is a data/RPC implementation, not a completed React screen or a production parity claim.
No catalog schema, record, identity decision, provider assertion or project configuration is written.

| Data | Unit and policy |
|---|---|
| Selection | Distinct source ids; optional collection, inclusive earliest-issued year bounds and work kind. Without year bounds, undated sources remain selected. `unknown` is explicit, not `other`. |
| Years | Earliest parsable issued version, using `normalizeYear` and the existing bibliometrics ordering; one year per source. |
| Authors | Represented identities are distinct author ids, never merged by display name. Productive-author rows count all selected version-level authorships, including repeated versions. |
| Affiliations | Existing `bibliometrics` tables and affiliation decisions: once per institution key/country per authorship; raw unresolved institution text remains distinct from ROR-resolved keys. Missing-affiliation and missing-country denominators are authorships, not works. |
| Venues | Once per unique declared container per source across all its versions. A work can appear in several venue rows; rows overlap. Coverage counts works with any container; missing is selected works with none. Distinct-venue KPI includes all rows, not just displayed rankings. |
| Keywords | Existing `groupKeywordLabels` normal forms, once per source/form. No concept expansion, project keywords or taxonomy substitution. |
| Citation snapshots | Latest **valid citation-bearing assertion per source/provider**, ordered by actual ISO date/time and deterministic descriptor-id tie-break. A later descriptor without a citation count does not erase an earlier count. Safe non-negative integers only; zero is present, missing is not zero. Providers are never summed. Omitted provider chooses the first available provider id in lexical order, or `null` if none exist. |
| Snapshot dates | Every ranked/exported work carries its own `asOf` and descriptor id. The date range spans actual assertions; it is not a single fabricated observation date, trend, h-index or normalized impact. Invalid ISO calendar dates are not observations. |
| Choices | Collection membership ids, earliest years, represented work kinds and valid snapshot providers from the requested real library, before analytical filters. The catalog has no projected collection-name records: ids are returned honestly, not sample names. |
| Coverage | Year/kind/venue/keywords/references/snapshot coverage uses selected works. Authorship tables keep their separate units. Invalid catalog records are reported as a count, not silently presented as a complete library. |

The summary returns complete year/kind distributions and at most 100 venue, author, institution,
country, keyword and citation ranking rows; untruncated denominators remain explicit. The bounded
work-page query below supplies all matching works for drill-down and selection export, rather than
embedding an unbounded catalog in every summary. Consumers must preserve filters and provider while
paging; concurrent library changes require restarting an export, not combining inconsistent pages.

All five networks delegate accumulation, full/fractional weights and coverage to `networks.ts`.
Selection restricts citing sources and their versions/authorships/keywords, but **does not delete
references to unselected targets**: stored outdegree and co-citation denominators include those
references, and bibliographic coupling can join selected works through an unselected reference.
Only selected endpoint entities are shown. Threshold drops differ from visualization omissions.
The response's `network` is the full retained model for JSON export; `visualization` contains up to
20 highest-occurrence nodes by default (maximum 200) and only their retained links. Neither contains
invented layout, clusters or provider completeness. Provider completeness stays `unknown`.

## Options considered

### Option A — Resolve everything with a model or fuzzy matching, automatically

- **Pros:** fastest to a clean index.
- **Cons:** silent false merges of people and concepts; irreversible in practice once downstream counts depend on them.
- **Rejected because:** violates ADR-0005's rules and makes bibliometric results unauditable.

### Option B — Only explicit manual bindings (status quo)

- **Pros:** no false merges.
- **Cons:** does not scale; "FEM" must be bound by hand in every library.
- **Rejected because:** the deterministic layer is safe and removes most of the work.

### Option C — Store affiliation and country on the author

- **Pros:** simpler records and queries.
- **Cons:** wrong for any author who moved; bibliometrics by country would be falsified.
- **Rejected because:** time-dependent facts belong to the authorship.

### Option D — Layered resolution with proposals (chosen)

- **Pros:** certain steps automatic, uncertain steps visible and reviewable, replaceable layers.
- **Cons:** a queue of proposals needs a reviewer.

## Consequences

### Positive

- Keyword and author duplication drops through the deterministic layer without risking false merges.
- Institutions and countries become queryable with their uncertainty.
- Inferred keywords later plug into the same proposal mechanism.

### Negative

- Proposals pile up unless someone reviews them; an unreviewed queue leaves variants ungrouped.
- Normalization rules are language- and field-dependent ("FEM" versus "fem"); some will be wrong and must be reversible.
- ORCID and ROR coverage is partial; many authors and affiliations will stay unresolved.

### Neutral

- Which layer resolves most real cases is unmeasured. The maintainer's own `.bib` file is the first real input to measure it on.

## Acceptance (prospective, not executed)

- "finite element method" and "finite-element method" share a normal form; "FEM" does not until a vocabulary proposal is approved.
- Two authors with the same name and different ORCIDs stay separate; one author with two spellings and one ORCID is one person with two aliases.
- An author whose affiliation changed between two papers has two authorship affiliations, not one.
- A bibliometric count reports how many records lacked the field it counts.
- Re-running normalization changes no existing record.

## Reconsideration triggers

Revisit layer (b) if a vocabulary's proposals are wrong often enough to cost more review than they save. Revisit storing proposals if the queue cannot be kept reviewed.

## Compliance

Complies with ADR-0005 (no name-only merges, explicit keyword equivalence), ADR-0009 (scoped per library), ADR-0010 (enrichment, provenance, coverage) and the rule that derived views are not the truth (ADR-0002). Extends the design of the library and adds the bibliometric queries mentioned in #11.

## Amendment: acceptance review (2026-12-10)

**Accepted.** Keyword assertions live in the library (`vocabulary/assertions.jsonl`, `packages/harness/src/keyword-assertions.ts`), as [ADR-0038](0038-vocabulary-belongs-to-the-library-projects-select.md) decided, not in the project's `keywords/` as section 4 of this record says.

**Changes to the decision, to build:**
1. Variants proposed by a model are measured on a labelled sample of the maintainer's library (precision, with the sample size) before they count in the Keywords view. The two-order stability check shows that the answer is stable, not that it is right.
2. A merge of two authors by name alone stays a proposal for ever; only a shared ORCID or a person's approval binds them.

Accepted here means the design intent is accepted (README of this folder). By the maintainer's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.

## Note 2026-12-24: proposed joins of authors

Built: names that may be one person wait in the group *People* of the review queue, with why. The person joins them or keeps them apart, and either answer is recorded. Bibliometrics counts a joined person once. A name alone never joins anybody.
