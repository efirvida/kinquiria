# ADR-0011 — Authors, institutions and keywords: deterministic normalization, proposals for the ambiguous, decisions by people

**Date:** 2026-10-24
**Status:** Proposed (design intent only; nothing implemented or measured)
**Implementation (2026-10-24):** Partial: keyword normal forms (`packages/library/src/keywords.ts`), author merge proposals (`authors.ts`), reference tree (`reference-tree.ts`), read-only tools. Not done: ORCID or ROR lookups, affiliations, approving proposals, bibliometrics.
**Supersedes:** —
**Related:** [ARCHITECTURE.md](../../ARCHITECTURE.md) §22.2; [ADR-0005](0005-canonical-bibliographic-ingestion.md); [ADR-0009](0009-named-libraries-with-resolution-path.md); [ADR-0010](0010-acquisition-and-enrichment.md)

## Context

`packages/library` has the records: `AuthorRecord` (validated ORCID assertions and documented aliases), `AuthorshipRecord`, `KeywordLabelRecord`, `ConceptRecord` with explicit attributed equivalences. Almost nothing fills or queries them.

- "FEM", "finite element method" and "finite-element method" are three unrelated labels unless someone binds them by hand.
- Authors are stored with an ORCID only when the source declared one. Nothing asks ORCID or a provider, and there are no affiliations, institutions or countries.
- Citation edges exist but nothing walks them as a tree, and bibliometric questions (co-authorship, counts by institution, country or concept, trends) have no data to stand on.

ADR-0005 already fixes two rules this ADR keeps: the same name never implies the same person, and keyword equivalence is explicit, never implicit synonym expansion.

## Decision

### Keywords

1. **Layers, from certain to uncertain.** (a) *Deterministic normalization*: case, Unicode form, hyphen and punctuation, whitespace, singular and plural, word order where declared safe. Labels that normalize equal share a **normal form** and are grouped. (b) *Vocabulary-backed synonyms*: an external controlled vocabulary (for example OpenAlex concepts, MSC2020) proposes that two labels are one concept, with the vocabulary named as the origin. (c) *Everything else* is a **proposal** awaiting a recorded approval.
2. **Grouping by normal form is not a concept binding.** It is a derived index; the original labels stay. A `ConceptEquivalence` is still explicit and attributed (`approvedBy`). Layer (b) proposals are stored as pending with their origin and become equivalences only when approved by a named person or by a named policy the owner configured.
3. **Queries declare their expansion.** A keyword query says whether it uses normal forms only, approved concepts, or both, and reports which it used. No silent expansion.
4. **Inference of new keywords from abstract or full text is a later, non-deterministic capability.** When built (agent or skill), its output is a proposal with model, procedure and exposure recorded, never an equivalence or a declared keyword. Declared author keywords and inferred ones stay distinguishable.

### Authors and institutions

5. **Resolution by layers.** (a) ORCID, validated, when present. (b) A provider's author identifier (for example OpenAlex), stored as an asserted alias with origin. (c) Similarity of name, coauthors and affiliation, which only **proposes** a merge. A merge of people is never made on name alone, and conflicting identifiers stay unresolved.
6. **ORCID lookup is an enrichment (ADR-0010).** The public record supplies name variants and employments for an ORCID already known. It is not used to *find* an author by name and accept the first hit.
7. **Affiliations belong to the authorship, not the person.** Each `AuthorshipRecord` (a person on one version) carries the affiliation as printed and, when resolved, an institution identifier, with a date. People change institutions; storing it on the person would rewrite the past.
8. **Institutions use ROR identifiers** when a resolution exists, with country and type taken from the ROR record as assertions with provenance. An unresolved affiliation string is kept as is and counted as unresolved.
9. **Provenance on every assertion**: provider, query, date, retained raw payload where licensing allows (ADR-0010 §2).

### Reference tree and bibliometrics

10. **Citation structure is stored as edges; trees and networks are views.** A tree of references or citations from a Source (depth, direction) is computed from `CitationEdge`; it is not stored. Expansion beyond what is stored is ADR-0010 §8.
11. **Bibliometrics comes last and stores nothing new.** Counts and networks by author, institution, country, concept and year are derived queries. Each reports its **denominator**: how many records were counted, how many lacked the field (no ORCID, unresolved affiliation, no references), and which providers were incomplete. A table without its denominator is not produced.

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

- Which layer resolves most real cases is unmeasured. The owner's `referencias.bib` is the first real input to measure it on.

## Acceptance (prospective, not executed)

- "finite element method" and "finite-element method" share a normal form; "FEM" does not until a vocabulary proposal is approved.
- Two authors with the same name and different ORCIDs stay separate; one author with two spellings and one ORCID is one person with two aliases.
- An author whose affiliation changed between two papers has two authorship affiliations, not one.
- A bibliometric count reports how many records lacked the field it counts.
- Re-running normalization changes no existing record.

## Reconsideration triggers

Revisit layer (b) if a vocabulary's proposals are wrong often enough to cost more review than they save. Revisit storing proposals if the queue cannot be kept reviewed.

## Compliance

Complies with ADR-0005 (no name-only merges, explicit keyword equivalence), ADR-0009 (scoped per library), ADR-0010 (enrichment, provenance, coverage) and P2 (derived views are not truth). Extends ARCHITECTURE §22.2 and adds the bibliometric queries mentioned in #11.
