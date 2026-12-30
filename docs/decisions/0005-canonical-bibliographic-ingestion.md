# ADR-0005 — Resolve bibliographic identity before canonical admission

**Date:** 2026-10-15
**Status:** Accepted (design intent; the resolver is `packages/library/src/resolve.ts` and examples 1–14 run as tests in `acceptance*.test.ts`; EvidenceLink not checked). Corrected 2026-12-08 by an audit against the code.
**Implementation (2026-10-24):** `packages/library/src` (adapters for BibTeX, RIS, CSL-JSON, eight providers and extracted references; normalize, resolve, admit; pending; identity operations).
**Supersedes:** —
**Related:** [ARCHITECTURE.md, libraries](../../ARCHITECTURE.md#libraries); [ADR-0002](0002-recoverable-portable-ledger.md); [ADR-0003](0003-incremental-validation-roadmap.md)

## Context

Different bibliographies can name the same paper with different keys, while one key can name different papers. Repeated imports and extracted reference lists must not inflate the library or confuse citation with evidential support. Efficient graph queries require structured records, not reparsing papers or prose on each query. Provider coverage and approximate matching are incomplete.

## Decision

Use **one normalize → resolve → admit pipeline** for BibTeX, RIS, CSL-JSON, provider APIs and references extracted from documents. No connector bypasses resolution. Retain original payloads/mentions and provenance before normalization; pending material is not a canonical Source.

### Identity and admission

| Concept | Contract |
| --- | --- |
| Canonical Source | Stable internal ID, independent of external identifier or citation key |
| External identifiers | Typed, normalized aliases with origin and validation status; exact matches require compatible metadata |
| Citekeys | Import-scoped aliases only; not global keys or evidence of identity |
| Work/version/asset | Distinguish the intellectual work, its versions and concrete hashed assets; preprint and publication can be related without collapsing versions; corrections/retractions remain explicit related records |
| Authors | Resolve ORCID and documented aliases with provenance; same name alone never merges people; conflicting identifiers remain unresolved |
| Keywords | Retain original labels separately from concepts; equivalence requires an explicit recorded mapping, not implicit synonym expansion |

Normalize only under declared rules (for example identifier prefixes/case where appropriate), retaining originals. An exact identifier with incompatible title, author or version metadata is a visible conflict, not unconditional deduplication. Fuzzy/title/name matches propose candidates; ambiguous or unresolved references stay pending and do not create speculative duplicate canonical Sources. Record a bounded resolution decision, including abstention, rather than promise perfect matching.

An admitted import reuses existing compatible entities and relationships. Repeating the import must not increment canonical Sources, authorships or CitationEdges. Multiple original mentions may still be retained with distinct document/import provenance; exact retry of the same ingestion operation is idempotent under [ADR-0002](0002-recoverable-portable-ledger.md). New provenance or a new accepted metadata revision is not a new work.

### Structured reference graph and storage

Portable **JSON/JSONL entity records plus retained revisions and append-only event history** are the readable persistence default. YAML configures library paths, policies and adapters; it is not a parallel editable bibliography. Indexed SQLite is derived and rebuildable only from reconciled durable state. It serves graph queries without reparsing papers/prose or becoming a second editable authority. This refines the record/index formats left open by ADR-0002; operation recovery and conflict preservation still apply.

Keep these relations separate:

- **Original reference mention:** raw reference text/key, source document/version, locator and extraction/import provenance; may remain unresolved.
- **CitationEdge:** a resolved directed citation from a citing source/version to a cited source/version as known; repeated mentions point to one canonical edge for those endpoints and relation. Do not guess a cited version when unknown.
- **EvidenceLink:** a claim-level `supports`, `refutes` or `mentions` assessment with version-bound evidence and locator; a citation alone establishes none of these assessments.
- **Collection membership:** user organization or a saved view, not citation or support.

Queries should support outgoing/incoming citations, unresolved mentions, collections, identifier/author/keyword resolution, claim support/refutation and revision impact through the derived index. Missing resolution remains visible. Crossref/OpenAlex responses retain provider, retrieval time, query/version where available, payload and coverage limitations. **Zero returned references does not mean the paper has no citations.** A provider outage or partial record must not remove existing edges or mark absent checks as passed.

### Provenance, correction and library scope

Retain field-level origins, original values, normalization rule/version and resolution decisions. Conflicting values coexist until explicitly reconciled; provider priority is not silent truth. Merges and splits must be reversible, retaining prior IDs, revisions, alias mappings and event history. Locators and checks remain bound to their original source/version/asset hashes. Never silently retarget EvidenceLinks or transfer a historical pass after identity correction; affected current uses require explicit rebinding/reassessment.

Persistent deduplication operates **within one authorized library**. Federation across independent libraries is a view over library-qualified IDs: possible equivalences may be displayed without mutating either library. Read access across a resolution path grants no cross-library write or merge authority. An explicitly authorized local import still passes through the common resolver.

### Acceptance examples (executed as tests)

Counts below concern canonical entities/relations in one library, not retained raw mentions, pending inputs or event records. Unless stated, examples are independent fixtures; counts are expected deltas, not observed results.

| Input / starting state | Expected identity and count changes |
| --- | --- |
| Same paper, compatible DOI metadata, keys `alice24` and `survey7`; fixture has one identified author | First admission: +1 Source, +1 author, +1 authorship. Second: +0 for each; both import-scoped keys and origins retained |
| Same key `smith24`, two papers with distinct compatible identifiers and identified authors | +2 Sources, +2 authors, +2 authorships; key scoped to each import, never overwrites the first paper |
| Replay the same BibTeX/RIS/CSL-JSON/API/extracted-reference payload after successful resolution | +0 Sources, authors, authorships and CitationEdges; exact operation retry adds no duplicate mention, while a genuinely new mention retains its origin |
| Existing citing paper mentions the same resolved target twice; target already exists | +0 Sources/authorships, +1 CitationEdge on first resolution; second mention and later imports add +0 edges; both original mentions survive |
| Exact DOI matches, but supplied title/authors conflict materially | Pending conflict; +0 canonical Sources/authors/authorships/edges and no accepted field overwrite; retain competing payload |
| Similar titles without a reliable identifier, or an unresolved extracted reference | Candidate/pending record only; +0 canonical Sources/authors/authorships/edges until explicit resolution |
| Preprint v1 and publication are explicitly resolved as versions of one work | +1 work-level Source from empty state, two version records and distinct hashed assets; correction adds an explicit related record/revision, never rewrites v1 evidence |
| Two authors share a name without corroborating identity | Do not merge; leave the ambiguous authorship pending, canonical author/authorship counts unchanged. A later validated ORCID alias can reuse one person without duplication |
| Two keyword labels look synonymous | Preserve both labels; +0 concept-equivalence mappings until explicit approval; searches do not silently expand synonyms |
| Merge is later found wrong and split | Restore distinct identities through retained history; old checks/locators still bind their original revisions, and affected current links require reassessment, not silent retargeting |
| Two independent libraries contain the same DOI | Federated view may show equivalence; +0 canonical entities/edges in either library and no writes without separate authorization |
| Crossref/OpenAlex returns zero references | Preserve existing graph and coverage limitation; +0 edges from that response, no assertion of no citations |
| Malformed import or ungranted cross-library write | Reject before canonical admission; canonical Sources/authors/authorships/edges, accepted fields and bindings unchanged; rejection/provenance may be retained separately |

M1 fixes minimum identity, idempotence, revision binding and integrity contracts before richer imports. M2 exercises normalization/resolution and structured graph queries through the public ingestion boundary. These examples are executed as acceptance tests or proof of implementation.

## Options considered

### Option A — Key sources by DOI or BibTeX citekey

- **Pros:** Simple lookup and familiar labels.
- **Cons:** Missing/conflicting identifiers, key collisions and changing metadata break identity.
- **Rejected because:** External identifiers are evidence for resolution, not stable internal identity.

### Option B — Shared resolver, portable records, derived index (selected)

- **Pros:** Consistent admission and idempotence across connectors; efficient queries with inspectable provenance.
- **Cons:** Pending queues, conflict review and reversible corrections require substantial machinery.
- **Rejected because:** Not rejected; selected subject to M1/M2 evidence.

### Option C — Admit everything, deduplicate later with fuzzy matching

- **Pros:** Low-friction ingestion and immediate apparent coverage.
- **Cons:** Inflates canonical counts and risks irreversible mismerges/evidence retargeting.
- **Rejected because:** Ambiguity belongs in pending records, not speculative canonical duplicates.

### Option D — Reparse prose per query or maintain editable JSON and SQLite copies

- **Pros:** Avoids an initial graph model or makes direct SQL edits convenient.
- **Cons:** Repeated parsing cost, unstable resolution and competing authorities.
- **Rejected because:** Query projections must be derived from one reconciled durable record/history contract.

## Consequences

### Positive

Repeated ingestion preserves canonical identity while retaining independent mention provenance. Citation, support and organization queries have distinct semantics and portable records.

### Negative

Resolution and pending review cost time; provider gaps limit coverage. Alias, version, merge/split and field-provenance history increase storage and interface complexity. Incorrect matches still require human correction; stable IDs do not eliminate ambiguity.

### Neutral

Serialization details and resolver algorithms remain future work; JSON/JSONL plus indexed SQLite is a reversible default, not a tested durability or performance claim. Revisit it on demonstrated recovery, query or handoff failures. Existing code/schema contracts remain skeletons, not normative implementation.

## Compliance

Extends the design of the library, its identities, provenance and queries while retaining [ADR-0001](0001-scoped-versioned-checks.md) revision-bound checks and [ADR-0002](0002-recoverable-portable-ledger.md) recovery intent. [ADR-0004](0004-local-first-scientific-extraction.md) governs extraction fidelity, not canonical bibliographic identity; [ADR-0003](0003-incremental-validation-roadmap.md) retains the pending gates.

## Note 2026-12-24: a conflict of an import is decided on screen

Built. A document whose DOI, ISBN, or title and authors match a reference of a library waits in *Imports* with the reason, and the person says whether it is the same work or two. "Two works" is recorded with the document and is not asked again, in any library that holds that identifier. Nothing is joined or kept apart without that answer.

## Note 2026-12-24 (2): two references of a library are merged, and split again

Built: *Merge with another…* and *Split into 2 records…* in the "…" of a reference.

- **The decision is one identity event of the library** (`packages/ledger/src/identity.ts`), with the fields the person kept from the other record. No source, file, note, claim, map or manuscript is rewritten: the reading view joins them (`packages/library/src/merges.ts`), and the id and the citation key of the other record go on naming the reference. Old links, cards and `\cite` keep working.
- **A claim that rests on the other record stays**, and the check of its passage counts again only when it is done after the merge. The dialog names those claims before the person decides.
- **A split undoes the last join.** Each record is read again as it was, with the notes and claims made on it. An edit made while they were one stays with the reference that stayed.
- **Only references of the same library**, and only in one that can be written. A merge event with no kept fields, as the earlier tests of the ledger write it, stays a recorded mapping that no reading view applies.
- A manuscript that cites both keys gets two entries of the same work in its bibliography until one key is changed.

## Note 2026-12-26: a Zotero library that is in use is read, and never written

Built: *Import from Zotero…* in the "+" of the Library and in Documents to review (`packages/workbench-server/src/zotero.ts`).

- **It reads the Zotero that is open on this computer**, through the local interface Zotero itself offers at `127.0.0.1`. No key, no account and no request to the network. When Zotero is closed, or does not let other programs read it, the dialog says so and what to do.
- **What is read enters as any import does**: each reference is a document to review, with its tags as keywords, its citation key when it has one, and a copy of its PDF if the person asks for it. No reference enters a library without the person.
- **A place is read again by what changed.** The version of each item is kept in `.kinquiria/imports/zotero.json`, so the next time only what is new or changed since that day is offered.
- **Nothing is written in Zotero.** Notes, tags and corrections made here stay here: two programs that write the same library need a rule for every conflict, and a mistake would damage a library the person also uses for other work.

## Note 2026-12-29: a library of EndNote is read from its file

Built: *Import from EndNote…*, beside the one of Zotero (`packages/workbench-server/src/endnote.ts`, `endnote-library.ts`). Both hand what they read to one piece, `reference-import.ts`, so a reference waits for review in the same way whatever program it comes from.

- **It reads the file, not the program.** EndNote offers no local interface, and it keeps its library in a file of the person: `.enl` with its folder `.Data`, or both in one `.enlx`. Since version 20 that file is a SQLite database, which is opened for reading only.
- **An older library is refused with the way out.** Before version 20 the file has a private form. The XML that every version exports is read instead.
- **What comes**: references with their keywords, and a copy of their PDFs when they are there. What is in the bin of EndNote does not come.
- **What does not come yet**: groups and notes. The one public library at hand has no groups, and their form is not taken as known until a real one confirms it.
