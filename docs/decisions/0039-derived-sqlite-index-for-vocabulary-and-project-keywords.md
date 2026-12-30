# ADR-0039 — A derived SQLite index for the vocabulary and the project's keywords

**Date:** 2026-10-30
**Status:** Accepted (the maintainer's decision, 2026-10-30: add a derived SQLite index; the files stay the truth)
**Implementation:** built (unit 3, 2026-10-30). `packages/harness/src/vocabulary-index.ts` (the two kinds of index and `openProjectMembership`), `project-selection.ts` (the selection log), `packages/workbench-server/src/keyword-selection.ts` and the methods `keywords.selection.list` / `.add` / `.remove`. `inProject` is added to the rows of `keywords.provenance`, `vocabulary.concepts.list` and `taxonomy.get`. No place in the project can refer to a keyword, term, theme or taxonomy yet (decision 6), so today the index finds nothing cited; the machinery is tested with a scanner injected by the test.
**Implementation (2026-12-30):** a saved search is a place that cites, so the index finds what it was made for; the last sentence of the line above is out of date.
**Related:** [ADR-0038](0038-vocabulary-belongs-to-the-library-projects-select.md) (decisions 4 and 5), [ADR-0005](0005-canonical-bibliographic-ingestion.md) (JSON truth, SQLite only derived), [ADR-0007](0007-grounded-retrieval.md) and [ADR-0018](0018-semantic-retrieval-accelerator.md) (one derived index; `node:sqlite`), [ADR-0027](0027-library-query-port.md) (qualified references; a derived SQLite engine is allowed behind the port), [ADR-0030](0030-one-notes-space-tagged-by-vocabulary-and-free-tags.md) (vocabulary tags on notes)

## Context

ADR-0038 decision 5 says the project's keywords are the selected ones plus every keyword the project cites, directly or through a preferred term, theme, taxonomy or saved keyword map, and that the cited set is derived on read. The maintainer asked, on 2026-10-30, for a derived SQLite index for this (files stay the truth).

Measured first, on this machine (Node 24, `node:sqlite`), with the fold of the append-only files as it is today. The only real library here, `~/.kinquiria/libraries/test`, has 40 sources, so the numbers are from a synthetic library whose source port returns 6 keywords per source, with 40 preferred terms of 4 forms and 20 themes of 5 includes (median of 7 runs):

| Sources / keywords | `keywords.provenance` | `taxonomy.get` | `vocabulary.concepts.list` |
|---|---|---|---|
| 250 / 300 | 3 ms | 8 ms | under 1 ms |
| 2,000 / 300 | 22 ms | 56 ms | under 1 ms |
| 20,000 / 3,000 | 219 ms | 464 ms | under 1 ms |

The fold is not slow at the sizes a project has. What would be slow is the new question: "where is this keyword cited, directly or through a term, theme or taxonomy?" asked for every row of a table, which means scanning the notes, maps, manuscripts and searches of the project and expanding terms and themes, once per row or once per request. That is what the index is for. A second measurement limits what can be said about large libraries: a synthetic library of about 400 admitted sources already fails to open ("ledger path count limit exceeded", the 10,000-path ledger walk of `pdf.ts`); that limit is not changed here.

## Decision

1. **Two kinds of derived index, both SQLite files under `<project>/.workbench/vocabulary-index/`.** One per library on the project's path (`<library id>-<hash of its root>.sqlite`) and one for the project (`project.sqlite`). They are never inside a library, because a library may be read-only and shared, and the same library may be read by several projects.
2. **What the library index holds.** Its preferred terms with all their variants, and its themes (the current themes; a taxonomy has no versions, [ADR-0040](0040-taxonomy-has-no-versions-only-a-change-log.md)) with the keyword normal forms each contains: a theme's **Includes** only, a term in an Include expanded to all its variants (also recorded as the theme's terms). Excludes are not in it. It is built from `vocabulary/concepts.jsonl` and `vocabulary/taxonomy.jsonl`.
3. **What the project index holds.** One row per (library, keyword | term | theme) that something in the project cites, with each place that cites it, already expanded: a cited keyword is itself; a cited term is itself and each of its variants; a cited theme is itself, its Includes' keywords and the terms it includes; a cited taxonomy is every theme of the library with their Includes. It is built by the citation scanners from the project's files and from the library indexes.
4. **What it serves.** `inProject: { selected, cited: [{ kind, label, path }] }` on the rows of `keywords.provenance`, `vocabulary.concepts.list` and `taxonomy.get`; and the counts and the cited-only list of `keywords.selection.list` ("In project N"). It does not serve the keyword counts per origin (the fold above is fast enough and depends on the sources, not only on the vocabulary files), the proposals, or the selection: the selection is read from its own log on every call.
5. **Derived, rebuildable, safe to delete.** Each file records a schema number and a fingerprint of what it was built from: size and mtime of the two vocabulary files of each library; size and mtime of every file under the paths each scanner watches; the schema. On open the fingerprint is compared; a different one, another schema, or a file that cannot be read (corrupt, partial, locked) is deleted and rebuilt in one transaction, never repaired. Nothing writes to these files except the rebuild. Deleting the folder gives the same answers; a test does that, and another corrupts the files.
6. **What can be cited today: nothing.** The scanners are the only way to cite. A scanner is added to `CITATION_SCANNERS` when a place has a reference syntax. Found on 2026-10-30:
   - **Notes:** `tags` in the front matter are free text; a vocabulary tag by id (ADR-0030 decision 2) is not built, and nothing says how an id is told from a free tag.
   - **Maps and canvases:** wikilinks are `[[ref:<library>:<source>]]` (sources) and `[[C-n]]`, read as a claim; a preferred term id is `C-nnnn`, so a term id is not distinguishable from a claim id. Node data holds no reference.
   - **Manuscripts:** `\cite` refers to sources only.
   - **Discover queries and saved searches:** a saved search stores `query` text, providers and years; the query builder's concept chips are not stored as references. *(Built on 2026-12-30: see the note at the end.)*
   - **Saved keyword maps:** the project stores none.
   These are listed in `CITATION_GAPS`. Matching a word of a query, a note tag or a manuscript to a keyword by text would invent a reference that the person never made; it needs the maintainer's decision and a syntax.
7. **The selection is not in the index.** It is an append-only log of the project (`.workbench/selection/selection.jsonl`, lines `{op: "add" | "remove", ref: {libraryId, kind, id}, by, ts}`); its current set is the fold. The keywords added before it existed (`keywords.project.add`, `keywords/base.json`) are read as selected keyword items of the libraries that have them, without being migrated or rewritten, and a person's removal (a log line) outranks them. Labels no library keyword matches are listed as `legacy.unresolved`.
8. **Removing from the selection never removes from the project while cited.** `keywords.selection.remove` unselects; the item stays among the project's keywords as cited, and the answer lists where (`stillInProject`).

## Consequences

- Positive: "where is this cited" is one indexed lookup per row; the files remain the only truth; no library file is touched by a project.
- Positive: the expansion rules (Includes only, all variants) live in one place and are tested once.
- Negative: a second representation to keep consistent. The fingerprint is size and mtime; a change that keeps both (a hand edit in the same nanosecond to the same size) would not be seen until another change; deleting the folder fixes it.
- Negative: until a reference syntax exists, the cited half of ADR-0038 decision 5 has no input; the UI can show "In project N" but N counts selections only.
- Negative: the older project keywords are read as selected on every call; re-adding one with `keywords.project.add` after a person removed it from the selection does not bring it back.
- Neutral: the index does not speed up the keyword fold; it was not slow.

## Compliance

Complies with ADR-0002 and ADR-0005 (the files are the truth; SQLite is derived, rebuildable and never edited by hand), ADR-0007 and ADR-0018 (one derived index per concern, `node:sqlite`, deleting it and rebuilding gives a working system), ADR-0027 (items are qualified references: library id and item id) and ADR-0038 (decisions 4 and 5: Includes only, variants expanded, cited derived on read and never stored as a selection).

## Note 2026-12-30: a saved search cites what it was made with

A search made in the builder keeps, beside its text, what its words were chosen from (`cites`: `kw:<library>/<keyword>`, `term:<library>/<id>`, `theme:<library>/<id>`), and saving it keeps them with the search. They are what the builder shows as keywords, terms and themes of the vocabulary; nothing is guessed from the text of a query that rows cannot show, nor from the searches of an agent.

- **Only a saved search counts.** A search that was only run is history: it cannot be taken back, so what it used could never leave the project. This narrows ADR-0038 decision 5, which also names queries.
- **Removing the saved search removes the citation**, as with a note.
- Searches saved before this cite nothing until they are saved again.
