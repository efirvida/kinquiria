# ADR-0008 — External literature discovery enters only through the ingestion pipeline

**Date:** 2026-10-23
**Status:** Proposed (design intent only; findpapers not evaluated by execution)
**Supersedes:** —
**Narrowed by:** [ADR-0010](0010-acquisition-and-enrichment.md) (discovery is one of two entries to the shared enrichment path)
**Related:** [ARCHITECTURE.md](../../ARCHITECTURE.md) §10.7, §22; [ADR-0004](0004-local-first-scientific-extraction.md); [ADR-0005](0005-canonical-bibliographic-ingestion.md); [ADR-0007](0007-grounded-retrieval.md)

## Context

`packages/library` imports BibTeX and extracts references but cannot discover literature. [findpapers](https://github.com/jonatasgrosman/findpapers) (MIT, Python 3.11+) offers boolean multi-database search (arXiv, Crossref, IEEE, OpenAlex, PubMed, Scopus, Semantic Scholar, WoS), cross-database deduplication, citation snowballing, similarity lookup and JSON/BibTeX/CSV export, per its README. Its coverage, correctness, rate-limit behaviour and API stability were **not** tested here. ADR-0005 requires that no connector bypass normalize → resolve → admit; provider gaps (e.g. zero references) must not read as "no citations".

## Decision

1. **Discovery is a connector, not an authority.** Results enter as pending candidates through the ADR-0005 pipeline. findpapers' own deduplication is advisory; the library resolver decides identity.
2. **Process boundary.** findpapers runs as a local Python subprocess or script emitting JSON; no import into TypeScript packages. Version pinned; license rechecked at pin time.
3. **Provenance per record.** Store provider, query string, date, tool version and retained raw payload (where licensing allows). Snowball depth and direction are recorded as part of the query.
4. **Explicit grants.** Network access, API keys (names only, never values in records) and request budgets require a grant, like other external operations. Keys for Scopus/IEEE/WoS are user-supplied and out of scope for defaults.
5. **Coverage is declared.** A search records which providers answered, which failed or were rate-limited, and that results are not exhaustive. Empty results are not evidence of absence.
6. **Retrieval handoff.** Admitted candidates become retrievable (ADR-0007) only for the text actually held; abstract-only records are flagged degraded.
7. **Discovery is not support.** A discovered or snowballed paper creates no `EvidenceLink` and no claim support.

## Options considered

### Option A — Own connectors (Crossref/OpenAlex clients in TypeScript)

- **Pros:** native stack, full control.
- **Cons:** reimplements query translation, pagination and dedup across providers.
- **Rejected because:** cost not justified before a demonstrated need beyond a few providers; kept as the fallback if findpapers proves unreliable.

### Option B — findpapers as subprocess connector (chosen)

- **Pros:** broad coverage, MIT, snowballing included.
- **Cons:** Python runtime dependency; unverified quality; upstream warns `main` is changing.

### Option C — Manual import only

- **Pros:** zero new risk.
- **Cons:** no discovery; manual `.bib` curation stays the only path.
- **Rejected because:** discovery and snowballing are the one observed gap with direct demand.

## Consequences

### Positive

- Discovery without weakening identity, provenance or the no-bypass rule.
- Replaceable: the contract is the JSON in, the pipeline out.

### Negative

- Python dependency and pinned-version maintenance.
- Provider licensing and API terms vary; some need paid keys.
- Dedup disagreements between findpapers and the resolver must surface as conflicts, adding review work.

### Neutral

- Quality advantage over manual search is unmeasured.

## Acceptance (prospective, not executed)

- Re-running the same search does not increase canonical Sources, authorships or CitationEdges.
- A provider failure appears in the coverage record and does not abort the others silently.
- A candidate whose DOI conflicts with its title stays pending.

## Reconsideration triggers

Replace with Option A if findpapers breaks on a pinned version, fails the idempotency criterion, or its licensing or provider terms change.

## Compliance

Complies with ADR-0005 (single pipeline), ADR-0004 (local-first, explicit grants) and ADR-0001. Suggested milestone: after the CLI/Pi entry point and ADR-0007 retrieval.
