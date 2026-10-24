# ADR-0009 — Scope libraries by name, with a resolution path declared per research

**Date:** 2026-10-23 (records a decision taken earlier in ARCHITECTURE.md §22.3.1, revision 4; that date was not recorded)
**Status:** Accepted (design intent; not implemented: the code has one library and no `library_id`)
**Implementation (2026-10-24):** Not implemented: the code has one library per directory and no `library_id`.
**Supersedes:** —
**Related:** [ARCHITECTURE.md](../../ARCHITECTURE.md) §22.2.2, §22.3, §22.3.1, §22.6 (OQ16), OQ10; [ADR-0005](0005-canonical-bibliographic-ingestion.md); [ADR-0003](0003-incremental-validation-roadmap.md); issue #16

## Context

The requirement is a library that is **shareable or independent per project**. The predecessor project answered the scoping question twice, and both answers are inputs here. Its records are quoted in §22.3; this ADR does not depend on that repository.

- Its `ADR-008` chose *"exactly ONE global library, not scoped to a project"*, with the rule *"a supplied project directory MUST NOT change which library is read"*. The same record listed the costs: *"Global state is global. Two concurrent writers now contend on one file"* and *"A single file is a single point of failure"*.
- That record rejected a fallback option (its `Option F`) because it would produce *"two candidate sources of truth"*.
- Its `ADR-009` had rejected a per-project database as the only scoping mechanism.

Collections were the predecessor's answer to scoping inside one global library. A collection is a view over a library. It groups, but it does not isolate. It cannot express "this is not shared", cannot carry a different policy per set, and does not survive the corruption of the one file. A global library with collections satisfies "shareable" but not "independent".

The load-bearing constraint is the objection to fallbacks: two places that can both hold "the" record for a paper are two sources of truth. Any scoped design has to dissolve that objection, not ignore it.

## Decision

Libraries are **named**. Each research declares a **resolution path** and the precedence among the libraries it reads, for example in `<research>/library.yaml`:

```yaml
resolution: [research-private, lab-shared, personal, global-public]
policies:
  research-private: { share: never,  retention: forever }
  lab-shared:       { share: group,  retention: 5y }
  personal:         { share: user,   retention: forever }
  global-public:    { share: public, read_only: true }
```

**The library is part of the reference identity.** This is what dissolves the two-sources-of-truth objection:

```text
Reference = ( library_id , canonical_id , content_hash )
            library://lab-shared/S-004@v1#sha256:9f2c…
```

A fallback creates two sources of truth only when a reference does not say which library it came from. With `library_id` in the identity, two records with the same DOI in different libraries keep distinct qualified identities. They may be equivalent or in conflict; the DOI alone does not decide which. An `EvidenceLink` cites the exact object it read, including its library, SourceVersion and Asset, so lineage stays unambiguous.

Rules that follow, stated so a change can be checked against them:

1. **Durable deduplication happens inside one library**, through the single ingestion path of §22.2.2 and ADR-0005.
2. **Across libraries, deduplication is a view.** A federated query groups candidates for presentation, with explicit correspondences and provenance. It never persists a merge.
3. **Precedence orders presentation, nothing else.** It applies only where an explicit correspondence between qualified identities exists. It does not prove identity, and it does not authorize merges, cross-library writes or silent retargeting. An internal ID of one library is never looked up as if it were global.
4. **Reading grants no write.** Read access to a library is not a write grant to it.
5. **Conflicts stay visible.** A conflict between libraries is shown with its provenance, not overwritten by the higher-precedence library.

**Reversible default:** start with a single library. Several libraries and federated resolution are added only on demonstrated demand. ADR-0003 placed that demand under M5, and M5 was closed as not activated on 2026-10-23 (`odd/tasks/m5-extensions-and-remote-compute.md` L6). So today this ADR fixes the identity shape and the rules above, not an implementation.

This is not the per-project database that the predecessor's `ADR-009` rejected. A resolution path is not a single scope. Search stays global by default when the path declares only `global-public`, and becomes private when the researcher declares a private library. The research makes that choice, not the system.

## Options considered

### Option A — One global library, with collections for grouping (predecessor `ADR-008`)

- **Pros:** One source of truth; deduplication is global and simple; no resolution rules.
- **Cons:** Cannot express "do not share"; one policy for everything; concurrent writers contend on one file; one corrupt file takes everything down.
- **Rejected because:** It meets "shareable" but not "independent per project". Its own record lists the contention and single-point-of-failure costs.

### Option B — One database per project as the only scope (predecessor `ADR-009`, rejected there)

- **Pros:** Real isolation; simple mental model per project.
- **Cons:** No sharing without copying; the researcher's library does not carry across projects; the same paper is re-ingested per project.
- **Rejected because:** It meets "independent" but not "shareable", and copying between projects recreates the two-sources-of-truth problem by hand.

### Option C — A fallback chain without the library in the reference identity (predecessor `Option F`)

- **Pros:** Sharing and isolation at once, with little machinery.
- **Cons:** A reference resolved through the chain does not say which library answered, so the same identifier can silently mean different records.
- **Rejected because:** It creates two candidate sources of truth. This is the objection the predecessor raised, and it holds for this option.

### Option D — Named libraries with a resolution path, library in the reference identity (selected)

- **Pros:** Expresses a solo researcher (one library), a lab (shared), a multi-institution collaboration (federated) and a reproduction setup (read-only public corpus). Policies per library, including restricted data licences (OQ10). Writes spread over files, so a corrupt or very large library does not block the others, and one can live on a network mount while the private one stays local.
- **Cons:** See Negative consequences.
- **Rejected because:** Not rejected.

## Consequences

### Positive

- "Shareable or independent per project" can be stated per research, rather than fixed by the system.
- Evidence keeps citing exactly what was read, with its library, so lineage stays unambiguous when libraries disagree.
- A failure is contained to one library.

### Negative

- A federated query can return equivalent or conflicting candidates from different libraries. Someone has to look at them; the system will not pick one.
- Qualified identities are longer, and every reference, export and index has to carry `library_id`. Adding it later to records that lack it is a migration.
- Identity and access control across libraries (who may read or write which) is unresolved. If its cost, or the cost of resolving conflicts, exceeds the benefit, this default must be revisited (§22.3.1).
- Nothing here is implemented or measured. `packages/library` has one library and no `library_id`; the design arguments are reasons, not benchmarks.

### Neutral

- Collections remain useful for grouping inside one library; they are not a scoping mechanism.
- The identity shape is fixed now so that single-library records written today can gain `library_id` without changing what a canonical id means inside its library.

## Compliance

- Records ARCHITECTURE.md §22.3 and §22.3.1 (OQ16, resolved in revision 4; summary in §22.6) as an ADR, as requested in #16. The architecture text stays the detailed proposal; this record does not change it.
- Complies with ADR-0005: one normalize–resolve ingestion path before canonical admission, and deduplication within one library distinct from view-only federation.
- Complies with ADR-0003: multiple libraries wait for demonstrated demand after the reuse gate.
- Reconsideration trigger: a demonstrated need for a second library, or evidence that identity/ACL or conflict-resolution costs exceed the benefit.
