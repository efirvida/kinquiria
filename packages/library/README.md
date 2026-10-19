# Bibliographic ingestion and reference queries

`@gentle-science/library` provides the M2a bibliography path: ingest → normalize →
resolve → admit, then query a rebuildable in-memory catalog. Portable JSON records
and the M1 ledger transaction/event protocol are authoritative; the catalog is not.
Adapters preserve declared metadata and problems, and never write canonical state.

## Quick path

Use the package exports in an ESM TypeScript caller (Node.js ≥22.19.0):

```ts
import {
  admitImport,
  ingest,
  LibraryCatalog,
  loadLibraryState,
} from "@gentle-science/library";

const root = "/path/to/workspace";
const parsed = ingest("bibtex", `
@article{example,
  title = {A bibliographic example},
  doi = {10.1234/example},
  author = {Doe, Jane},
  year = {2025}
}`, { inputName: "references.bib" });
const state = loadLibraryState(root);
const problems = [
  ...parsed.problems,
  ...parsed.entries.flatMap((entry) => entry.problems),
  ...state.problems,
];
if (problems.length > 0) throw new Error(problems.join("\n"));

const result = await admitImport({
  ...parsed,
  root,
  importId: "IMP-0001", // caller-owned, unique per new attempt
  state,
  actor: { id: "local-user" },
  ts: "2026-01-01T00:00:00Z",
});
if (!result.accepted) throw new Error(result.problems.join("\n"));

const catalog = LibraryCatalog.open(root); // rebuild after a write
if (catalog.problems.length > 0) throw new Error(catalog.problems.join("\n"));
const matches = catalog.byIdentifier("doi", "https://doi.org/10.1234/example");
const provenance = matches.map((source) => catalog.provenance(source.id));
```

`ingest(format, text, options?)` dispatches `bibtex`, `ris`, `csl-json`,
`provider-json` and `extracted-references`. The corresponding `ingestBibtex`,
`ingestRis`, `ingestCslJson`, `ingestProviderJson` and `ingestExtractedReferences`
functions are also exported. Provider options select `crossref` (default) or
`openalex`; input is a **recorded JSON response**, not a live request.

Load fresh state before each admission. Both admission routes return `accepted`,
`replay`, per-entry outcomes, created-record `counts` and `problems`. Pending
entries are visible records, not admission errors; rejected transactions report
zero created counts. Adapter diagnostics are separate from admission results, so
inspect them explicitly as above.

## Attempts, references and identity

- Reuse the same `importId` and operation (payload hash, adapter version, policy
  and route) for a protocol retry: a committed replay creates no records. Use a
  new ID for a new attempt; reusing an ID for a different payload is an error,
  not an overwrite. Citekeys are aliases scoped to that import.
- `admitReferences({ ...parsed, root, importId, state, actor, ts,
  citingVersionId, locatorOf? })` resolves references against existing sources;
  it never creates a source. `locatorOf(entry)` may supply a structural locator.
  Unresolved entries stay pending with raw text, reasons and candidates, without
  creating a mention or edge.
- Resolved mention identity is `(citingVersionId, exact input payload hash,
  position)`, independent of attempt ID or time. A new attempt for the same
  document/input/position reuses the mention and edge while recording the attempt.
  Another position or citing version retains a distinct mention. Edges are reused
  per `(citingVersionId, citedSourceId, cites)`.
- Stable internal IDs identify sources and people. DOI/arXiv/ISBN/URL assertions
  are normalized with provenance, not used as primary keys. Ambiguous identifiers,
  title candidates and incompatible metadata stay pending; they do not overwrite
  accepted fields or inflate canonical counts. Without an identifier, admission
  requires explicit `policy: { admitWithoutIdentifier: true }` and no candidates.
- Name equality never merges authors. Admission reuses authors by normalized
  declared ORCID. The current CSL adapter exposes ORCID only for exactly one
  declared author; a conflicting ORCID at that accepted author position makes a
  work reimport pending (`author-ambiguity`).
- Assertion `validationStatus` is `declared` or `normalized` on admission:
  normalization means syntax/checksum rules, **not external verification**.
  The contract also permits `externally-verified`, but importing provider metadata
  never grants that status. Missing status on legacy records is not validation.

## Bounded BibTeX parsing

BibTeX adapter v2 decodes six Latin-letter accent forms (diaeresis, acute,
grave, circumflex, tilde and macron) in title, author, container and publisher
input. `and` separators respect brace-protected names; only the literal
unbraced `others` sentinel is omitted. Exact original entry text is retained
by ingestion; unknown TeX commands remain visible rather than being evaluated.
Quoted values preserve backslashes, including unsupported commands.

Name normalization v2 exposes explicit BibTeX protected-name parsing through
`parsePersonName(raw, true)` and `personNameKey(raw, true)`. Default parsing
remains compatible with RIS, CSL and other callers. These are bounded input
rules, not arbitrary TeX processing or automatic author identity merging.

## Query and correction APIs

| Need | Exported API / behavior |
| --- | --- |
| Source and versions | `catalog.source(id)`, `versionsOf(sourceId)` |
| Citation graph | `outgoingCitations(citingVersionId)`, `incomingCitations(citedSourceId)` return edges with their mentions |
| Pending history | `pendingReferences()`, `unresolvedMentions()` (pending references need not have mentions) |
| Lookup | `byIdentifier(scheme, value)`, `byAuthor(name)` (comparison key, not person identity), `byKeyword(label)` (label comparison key, no synonym expansion), `inCollection(collectionId)` |
| Provenance and replay inspection | `provenance(sourceId)`, `aliases(importId)`, `catalog.state.imports` |
| Rebuild inspection | `loadCatalogState(root)`, `catalog.snapshot()`, `catalog.problems` |

A citation mention preserves raw text/position and an optional locator. A citation
edge states only `cites`, not support or refutation. Claim-level `EvidenceLink`s
remain the M1 relation; collection membership is organization, not citation.

`attachVersion({ root, sourceId, versionKind, relations?, asset?, actor, ts, ... })`
explicitly attaches a version to an existing work. Relations use
`{ kind, targetVersionId }` and must stay within that work. Preprint, publication
and correction remain distinct versions. An optional asset records the supplied
`mediaType` and `byteHash` (SHA-256 of the exact consulted bytes), plus optional
size/retrieval metadata; this does not fetch or verify the bytes. `versionsOf`
exposes asset IDs; the catalog does not provide an asset-query method.

`recordIdentityDecision({ root, kind: "merge" | "split", subjectSourceId,
otherSourceIds, reason, actor, ts })` appends an M1 identity event with mappings
and base revisions. `currentSourceId(id)` follows the current merge/split **view**;
`identityHistory(id)` exposes the decisions. Historical source/citation queries
keep their original bindings. `affectedBySupersededId(id)` reports version, edge
and mention IDs; `await catalog.affectedCurrentUses(id)` also reports evidence
links and M1 claim/artifact/question impact for explicit reassessment/rebinding.
Nothing silently retargets versions, assets, locators or evidence links, and no
historical check transfers to another binding. Check history remains available
through `FileLedger.checks` from `@gentle-science/ledger`.

`federatedEquivalence(leftCatalog, rightCatalog)` presents possible equivalence
from shared identifier assertions. It writes to neither library, shares no IDs
and performs no cross-library merge.

## Scope and limits

- The projection is in-memory, read-only and rebuildable from files. Reopen it
  after writes; unreadable/invalid records are reported in `problems`. There is no
  persisted SQLite index or `library.yaml`; policies are typed arguments with
  defaults. This implementation adds no external dependencies.
- Crossref/OpenAlex support is recorded-payload adaptation only. A response's
  `coverage.returned` is a fact about that payload; zero is not proof of no
  citations. There is no populated provider benchmark or population-level
  matching-accuracy claim, and no global scientific-verification status.
- Extracted-reference input consumes supplied JSON (`{ references: [...] }`),
  not PDF parsing. M2b's native PDF table and bounded formula → LaTeX extraction
  are separate work and are not delivered here.

See [M2a specs](../../odd/tasks/m2-bibliographic-ingestion.md) and the exported
[record contracts](src/records.ts) for exact field and validation definitions.
