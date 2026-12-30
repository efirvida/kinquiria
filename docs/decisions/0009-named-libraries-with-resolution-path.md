# ADR-0009 — Scope libraries by name, with a resolution path declared per research

**Date:** 2026-10-23 (records a decision taken earlier, in the first design of the architecture; that date was not recorded)
**Status:** Accepted, implemented but for access control
**Implementation:** Backend implemented for issue #191; see [Implementation](#implementation).
**Implementation (2026-12-30):** the interface is built too: libraries are made, added, ordered, renamed, set to read only and shared as one file (`docs/design/mockups/library-manager.html`). Access control waits for an application with several users.
**Supersedes:** —
**Related:** [ARCHITECTURE.md, libraries](../../ARCHITECTURE.md#libraries); [ADR-0005](0005-canonical-bibliographic-ingestion.md); [ADR-0003](0003-incremental-validation-roadmap.md); issue #16

## Context

The requirement is a library that is **shareable or independent per project**. An earlier project answered the scoping question twice, and both answers are inputs here. The lines of its records that matter are quoted below; this ADR does not depend on that repository.

- Its `ADR-008` chose *"exactly ONE global library, not scoped to a project"*, with the rule *"a supplied project directory MUST NOT change which library is read"*. The same record listed the costs: *"Global state is global. Two concurrent writers now contend on one file"* and *"A single file is a single point of failure"*.
- That record rejected a fallback option (its `Option F`) because it would produce *"two candidate sources of truth"*.
- Its `ADR-009` had rejected a per-project database as the only scoping mechanism.

Collections were the earlier project's answer to scoping inside one global library. A collection is a view over a library. It groups, but it does not isolate. It cannot express "this is not shared", cannot carry a different policy per set, and does not survive the corruption of the one file. A global library with collections satisfies "shareable" but not "independent".

The load-bearing constraint is the objection to fallbacks: two places that can both hold "the" record for a paper are two sources of truth. Any scoped design has to dissolve that objection, not ignore it.

## Decision

Libraries are **named**. Each research declares an ordered **resolution path** in
`<research>/project.yaml` ([ADR-0025](0025-project-descriptor.md)):

```yaml
library_configuration: project-yaml/1
libraries:
  - { id: research-private, root: libs/private, share: never }
  - { id: lab-shared, root: /shared/lab, share: group }
  - { id: personal, root: /shared/personal, share: user }
  - { id: global-public, root: /shared/public, share: public, read_only: true }
```

**The library is part of the reference identity.** This is what dissolves the two-sources-of-truth objection:

```text
Reference = ( library_id , canonical_id , content_hash )
            library://lab-shared/S-004@v1#sha256:9f2c…
```

A fallback creates two sources of truth only when a reference does not say which library it came from. With `library_id` in the identity, two records with the same DOI in different libraries keep distinct qualified identities. They may be equivalent or in conflict; the DOI alone does not decide which. An `EvidenceLink` cites the exact object it read, including its library, SourceVersion and Asset, so lineage stays unambiguous.

Rules that follow, stated so a change can be checked against them:

1. **Durable deduplication happens inside one library**, through the single ingestion path of ADR-0005 (normalize, resolve, admit).
2. **Across libraries, deduplication is a view.** A federated query groups candidates for presentation, with explicit correspondences and provenance. It never persists a merge.
3. **Precedence orders presentation, nothing else.** It applies only where an explicit correspondence between qualified identities exists. It does not prove identity, and it does not authorize merges, cross-library writes or silent retargeting. An internal ID of one library is never looked up as if it were global.
4. **Reading grants no write.** Read access to a library is not a write grant to it.
5. **Conflicts stay visible.** A conflict between libraries is shown with its provenance, not overwritten by the higher-precedence library.

**Reversible default:** start with a single library. Several libraries and federated resolution are added only on demonstrated demand. ADR-0003 placed that demand under M5, and M5 was closed as not activated on 2026-10-23, for lack of demand. So today this ADR fixes the identity shape and the rules above, not an implementation.

This is not the per-project database that the earlier project's `ADR-009` rejected. A resolution path is not a single scope. Search stays global by default when the path declares only `global-public`, and becomes private when the researcher declares a private library. The research makes that choice, not the system.

## Implementation

Issue #191 supplies the demonstrated demand and **supersedes the single-library-until-demand default** above. This is a backend-only slice, not delivery of that issue's UI scope. No UI or mockups were built.

- `packages/library/src/libraries.ts` implements create/read/rename for `<root>/library.json` (`id`, `name`, injected `createdAt`), an explicit-path JSON registry, ordered resolution, and qualified references. An unnamed library is still a directory with `library/` and no manifest; all existing `libraryRoot` APIs keep their behavior. Manifest ids are immutable lowercase slugs; display names can change. Registering another root with the same id fails; unregistering never deletes library files. Registry roots are stored absolute; relative roots in an existing registry resolve against that registry's directory. Missing roots, id mismatches and unnamed roots stay visible.
- **Project configuration (supersedes the original JSON serialization deviation):** selection,
  order and optional `share`/`read_only` fields live only in `project.yaml`. The harness reuses its
  declared YAML dependency and descriptor validator; the library package owns reusable selection
  validation and registry resolution, not YAML parsing. The old JSON reader/writer remain explicit
  compatibility APIs, not live project routing. ADR-0025 defines one-time, atomic conversion with
  `library_configuration: project-yaml/1`: preserve legacy policies missing from projected YAML,
  reject explicit order/policy conflicts without mutation, and never consult retained legacy JSON
  after stamping. An empty YAML selection never falls back to the registry. Missing IDs remain
  visible. Server imports and writable targets, plus discovery admission, honor `read_only`;
  `share` remains declarative metadata, not a sharing/access-control implementation. Existing write
  tools still target one explicit `libraryRoot`; this change does not introduce universal permissions.
- `packages/harness/src/libraries-tool.ts` provides `searchAcrossLibraries` and `catalogAcrossLibraries`: the former reuses unchanged `retrieveFromLibrary`, rebuilding one derived lexical index per library, merging scores descending and retaining path order on ties. Scores are corpus-local BM25 values, not calibrated probabilities across corpora. Missing/degraded coverage is reported. The catalog returns qualified sources and provenance with view-only `{doi, members: [{libraryId, sourceId}]}` equivalence candidates. Neither operation writes or persists a merge.
- Qualification is `<libraryId>:<sourceId>`, split at the first colon. The same DOI remains two records; existing ids, evidence locators and files are not rewritten or migrated.
- Five lazy harness tools: READ `library_list_libraries` (`workspace`, `registry`) and `library_search_across` (`workspace`, `registry`, `projectDir`, `query`, optional `limit` 1–100 and `match` any/all); WRITE `library_create` (`workspace`, `libraryRoot`, `id`, `name`), `library_register` (`workspace`, `libraryRoot`, `registry`), `library_rename` (`workspace`, `libraryRoot`, `name`). All paths, including registry-supplied roots, are workspace-confined and symlinks refused. Creation/registration are additive without confirmation; rename uses the existing person-confirmation gate. Write results identify `agent:harness`; manifest/registry metadata has no new audit ledger.

(Note of 2026-12-30: since then the interface of the libraries was built.) Copying sources, sharing/access control, a single index over the path, id/locator migration, and all UI remain open. The behaviour above is covered by tests that use no network; it was not observed in live use when this was written.

## Options considered

### Option A — One global library, with collections for grouping (earlier project, `ADR-008`)

- **Pros:** One source of truth; deduplication is global and simple; no resolution rules.
- **Cons:** Cannot express "do not share"; one policy for everything; concurrent writers contend on one file; one corrupt file takes everything down.
- **Rejected because:** It meets "shareable" but not "independent per project". Its own record lists the contention and single-point-of-failure costs.

### Option B — One database per project as the only scope (earlier project, `ADR-009`, rejected there)

- **Pros:** Real isolation; simple mental model per project.
- **Cons:** No sharing without copying; the researcher's library does not carry across projects; the same paper is re-ingested per project.
- **Rejected because:** It meets "independent" but not "shareable", and copying between projects recreates the two-sources-of-truth problem by hand.

### Option C — A fallback chain without the library in the reference identity (earlier project, `Option F`)

- **Pros:** Sharing and isolation at once, with little machinery.
- **Cons:** A reference resolved through the chain does not say which library answered, so the same identifier can silently mean different records.
- **Rejected because:** It creates two candidate sources of truth. This is the objection the earlier project raised, and it holds for this option.

### Option D — Named libraries with a resolution path, library in the reference identity (selected)

- **Pros:** Expresses a solo researcher (one library), a lab (shared), a multi-institution collaboration (federated) and a reproduction setup (read-only public corpus). Policies per library, including restricted data licences. Writes spread over files, so a corrupt or very large library does not block the others, and one can live on a network mount while the private one stays local.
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
- Identity and access control across libraries (who may read or write which) is unresolved. If its cost, or the cost of resolving conflicts, exceeds the benefit, this default must be revisited.
- The backend slice is implemented as described above; cross-library utility and performance are not measured. The design arguments are reasons, not benchmarks.

### Neutral

- Collections remain useful for grouping inside one library; they are not a scoping mechanism.
- The identity shape is fixed now so that single-library records written today can gain `library_id` without changing what a canonical id means inside its library.

## Compliance

- Records as an ADR what the first design of the architecture had settled: named libraries, a resolution path declared per research, and the library as part of the identity of a reference. Requested in #16.
- Complies with ADR-0005: one normalize–resolve ingestion path before canonical admission, and deduplication within one library distinct from view-only federation.
- Complies with ADR-0003: multiple libraries wait for demonstrated demand after the reuse gate.
- Reconsideration trigger: a demonstrated need for a second library, or evidence that identity/ACL or conflict-resolution costs exceed the benefit.

## Amendment (2026-12-26): a library inside the project comes before the registry

The registry of the computer has one folder for each library id. A project whose folder is copied keeps the id of its library,
and it was opened with the library of the first project: what was written in the copy went to the original. A project that is
moved, or brought to a computer whose registry does not know it, lost its library.

When the project file gives a library a `root` inside the project's folder, and the library in that folder has that id, that
one is used. The registry answers for the others.
