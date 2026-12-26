# ADR-0027 — The library is queried through one port with a standard JSON query language

**Date:** 2026-10-26
**Status:** Accepted (intent; maintainer, 2026-10-26)
**Implementation (2026-10-26):** `packages/library/src/source-query.ts` (port `SourceStore`, the validating proxy `guardedSourceStore`, the engine `MemorySourceStore`, the source view `sourceViews`) and `source-query-conformance.ts` (the shared cases, run by `source-query.test.ts` for every engine); the agent tool `library_sources` in `packages/harness/extensions/library.js`, active from the start, over every library on the project's path. The workbench's `library.sources` (the References table) goes through the same proxy with a 500-row page, its free-text filter written as a `$or` of `$contains` (plus an exact four-digit year); the source detail takes its shared fields from `sourceView`. Two visible changes in the table's filter: it now ignores accents, and part of a year ("202") no longer matches. Every read of a library goes through `loadCatalogState`, which keeps the loaded records, the catalog built on them and the source views until a record file changes (name, size or modification time of each file; an edit in place is seen). Measured on the maintainer's library (37 sources, about 600 files): an unchanged read went from about 170 ms to about 16 ms; the check costs about 25 µs a file, so a file watcher is the next step for libraries of tens of thousands of files. Not built: a SQLite engine (none measured as needed). Not observed live.
**Supersedes:** —
**Related:** [ADR-0005](0005-canonical-bibliographic-ingestion.md) (JSON records are the truth; SQLite only derived); [ADR-0009](0009-named-libraries-with-resolution-path.md); [ADR-0025](0025-project-descriptor.md); [ADR-0007](0007-grounded-retrieval.md)

## Context

The person asks the agent plain questions about the library: which works are imported, how many have a PDF, which are from 2024, by whom. No agent tool answers them: the views that know authors, year and PDF live inside the workbench server, and the agent's library tools are bibliometrics, networks and passage retrieval.

Load-bearing:

- **ADR-0005:** the library's truth is portable JSON records; any index is derived and rebuildable. No second editable store.
- **Scale may change.** In-memory filtering over the catalog is enough for thousands of sources. If a measured library is too slow, a derived SQLite index must replace the engine without changing the tool, the language or the callers.
- **The caller is a model.** The language must be easy to write correctly, validated before it runs, and impossible to turn into code or SQL injection.

## Decision

1. **One query port.** `SourceStore.query(query)` returns `{ total, rows }` or, with `groupBy`, `{ total, groups }`. Callers (the agent tool now, the server's list later) talk only to a facade that validates the query, applies caps and fans out over the project's libraries. The engine behind it is an adapter: `MemorySourceStore` over the catalog today; a `SqliteSourceStore` over a derived index if a measurement asks for it.
2. **One row model, the source view.** A flat projection of a source, computed in `packages/library` from the records: `qualifiedRef`, `libraryId`, `sourceId`, `title`, `authors[]`, `firstAuthor`, `year`, `venue`, `doi`, `workKind`, `keywords[]`, `hasPdf`, `searchable` (`full_text` | `abstract_only` | `not_indexed`), `openAccess`, `retracted`, `citations`, `importedAt`. The query names only these fields.
3. **The language is a subset of the MongoDB query document**, as JSON:
   - comparison: `$eq`, `$ne`, `$in`, `$nin`, `$gt`, `$gte`, `$lt`, `$lte`, `$exists`;
   - text: `$contains` (case- and accent-insensitive substring; on an array field, any element);
   - logic: `$and`, `$or`, `$nor` over filters, and `$not` over one field's conditions, as in MongoDB; a bare value means `$eq`;
   - plus `sort` (`[{ field, order }]`), `limit` (default 20, at most 200), `offset`, `fields` (projection) and `groupBy` (one field: counts per value, an array field counts each element).

   Chosen because models know it well, it validates against a closed schema, and every operator maps to a parameterised SQL `WHERE` (arrays through `json_each`). No regular expressions, no functions, no free-text SQL.
4. **Validation names the fix.** An unknown field or operator, or a value of the wrong type, is refused with the list of fields and operators. Nothing runs half-validated.
5. **Engines are interchangeable by test, not by promise.** One conformance suite of queries and expected answers runs against every adapter. A new engine is accepted only when it passes it unchanged.
6. **Read-only.** The port has no write operation. Changes still go through the library's own operations and the person.

## Options considered

### Option A — NeDB (or its maintained fork `@seald-io/nedb`)
- **Pros:** a Mongo-like query API out of the box.
- **Cons:** a second store beside the JSON records (two truths) or a replacement of them (losing readable records and history, against ADR-0005); the original package stopped at 1.8.0; a single-maintainer fork.
- **Rejected because:** it violates ADR-0005, and the query language can be had without the store.

### Option B — SQL strings from the model
- **Rejected because:** dialect errors, injection surface, and it binds the language to one engine.

### Option C — Fixed parameters per question (title, year, hasPdf…)
- **Pros:** simplest.
- **Cons:** every new question is a new parameter; no `or`, no grouping.
- **Rejected because:** it grows without end and is not a language.

### Option D — A query port with a Mongo-subset language and swappable engines
- Chosen.

## Consequences

### Positive
- The agent answers "what do I have" questions in one call, for any library on the project's path.
- Moving to SQLite is a new adapter that passes the suite; the tool and its callers do not change.

### Negative
- In-memory evaluation rebuilds the views on each call; fine for thousands of sources, measured before anything bigger.
- A Mongo subset is still a language to document and keep closed.

### Neutral
- Full-text passage search stays `library_retrieve` (ADR-0007); this port does not search inside texts.

## Compliance

Complies with ADR-0005 (no new store; any index derived), ADR-0009 (fans out over the resolution path) and ADR-0025 (the session supplies project and library). Reconsider when a real library makes the in-memory engine measurably slow.

### Workbench keyword projection (2026-10-28)

`library.sources` accepts the optional `includeKeywords: true` request flag for the Keywords view. It returns the source's stored keyword labels in that case; the flag is omitted by default, so the References table keeps its existing response shape and payload size. These are source labels, not inferred synonym or concept relationships.
