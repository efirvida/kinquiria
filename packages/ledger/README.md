# @gentle-science/ledger

The planned portable research ledger: readable entities, retained revisions, append-only events, a rebuildable index, canonical bibliographic identity, scoped version-bound checks and lineage/impact queries.

## Status

**Skeleton types only; no runtime implementation and no proven scientific semantics.** The types follow ADR-0001 and ADR-0006: checks are first-class records per dimension and revision, there is no derived `verified` status, and locators are W3C selectors. The public surface is not yet a stable guarantee.

M0a guarantee contract and M0b falsification + full-cost utility precede **M1 identity/idempotence + durable integrity**. All scientific M0 observations remain pending. See the [M0 protocol](../../odd/tasks/srh-m0-spike.md).

## Intended contracts

| Contract | Decision |
|---|---|
| Readable entity files + append-only events + rebuildable index | [ADR-0002](../../docs/decisions/0002-recoverable-portable-ledger.md) |
| Locator validity, semantic support, execution reproduction, methodological assessment | [ADR-0001](../../docs/decisions/0001-scoped-versioned-checks.md) |
| Each check binds revisions and records `pass`/`fail`/`inconclusive`/`not_run`; no global scientific `verified` | ADR-0001 |
| Changed dependencies require reassessment; withdrawn support does not imply falsity | ADR-0001 |
| Locator = structural address (W3C selectors); the quote is asymmetric evidence, never an admission gate | [ADR-0006](../../docs/decisions/0006-structural-locators.md) |
| Conflicts preserve alternatives; corrections append rather than rewrite event history | ADR-0002 |
| Portable bibliographic JSON/JSONL records/history; derived indexed SQLite; YAML configuration only | [ADR-0005](../../docs/decisions/0005-canonical-bibliographic-ingestion.md) |
| One normalize–resolve path for BibTeX/RIS/CSL-JSON/API/extracted references before canonical admission | ADR-0005 |
| Stable internal Source IDs; external IDs and import-scoped citekeys are aliases | ADR-0005 |

M1 must demonstrate recoverable operations across interrupted writes, manual edits, duplicate/missing events, missing entities and conflicting revisions. Reconcile durable files/events before rebuilding the index; never hide an incomplete operation behind an accepted index entry. This is a required future protocol, not an implemented crash-safety guarantee.

## Bibliographic identity and graph

M1 must fix minimum identity, idempotence and revision-binding contracts; M2 exercises imports/resolution and indexed graph queries without reparsing papers/prose. Same paper/different keys resolves to one canonical Source; same key/different papers remains separate. Repeated imports add no canonical Sources, authorships or CitationEdges while retaining original mentions and field provenance. Exact identifiers require compatible metadata; conflicting identifiers and fuzzy/unresolved matches stay pending, not speculative canonical duplicates.

Keep original reference mentions, directed CitationEdges, claim-level EvidenceLinks (`supports`/`refutes`/`mentions`) and collection membership distinct. A citation does not establish support. Distinguish work, version, hashed asset, preprint/publication and corrections. ORCID/aliases assist author resolution, but name equality does not merge people. Original keyword labels differ from concepts; equivalence must be explicit, never implicit synonym expansion.

Merge/split must be reversible with prior revisions and field-level origins retained. Do not silently retarget locators/EvidenceLinks or transfer checks after correction. Persistent deduplication is library-local; federation is a view over independent, library-qualified IDs, not a cross-library write grant. Provider provenance and incomplete Crossref/OpenAlex coverage remain visible; zero returned references does not mean no citations. See ADR-0005 for prospective acceptance counts and rejection-without-canonical-mutation examples, none executed here.

[ADR-0004](../../docs/decisions/0004-local-first-scientific-extraction.md) governs extraction artifacts: preserve raw assets/hash/version, native table cells versus estimated chart points/calibration/uncertainty, and raw versus normalized LaTeX. Markdown conversion cannot become table or locator authority. The ledger stores provenance and bound results; it does not require an OCR/model/converter stack.

## Boundaries

- Keep the import path lightweight: no model, network client or LLM SDK requirement.
- Report drift/conflicts; require explicit reconciliation, not last-writer-wins.
- Preserve historical checks but never transfer a pass silently to a changed revision.
- Retain counterevidence and uncertainty. Unavailable or unattempted checks do not pass.
- Distinguish execution reproduction from methodological assessment; missing environment evidence prevents a reproduction assurance.
- Promote temporary work explicitly; durable records must remain interpretable without Pi sessions.

Detailed rationale is in [ARCHITECTURE.md](../../ARCHITECTURE.md); default persistence mechanics remain subject to M1 evidence.
