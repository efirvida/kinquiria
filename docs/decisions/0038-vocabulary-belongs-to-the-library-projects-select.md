# ADR-0038 — The vocabulary belongs to the library; a project selects from it

**Date:** 2026-10-30
**Status:** Accepted (the maintainer's decision, 2026-10-30)
**Implementation:** storage and server methods built (unit 1, 2026-10-30); the project→library migration is built (unit 2, 2026-10-30); the project selection store and the cited index are built (unit 3, 2026-10-30, [ADR-0039](0039-derived-sqlite-index-for-vocabulary-and-project-keywords.md): `keywords.selection.*`, `inProject` on rows; no place in the project can refer to a keyword yet, so nothing is cited today). A library keeps its vocabulary in plain append-only files under `<library root>/vocabulary/`: `concepts.jsonl` (preferred terms and bindings), `proposals.jsonl` (review queue and decisions), `taxonomy.jsonl` (themes, versions, assignments) and `assertions.jsonl` (manual and accepted inferred keywords), with `*.lock` beside them while a write runs. Line formats are those of ADR-0030 decision 10, unchanged. The `vocabulary.*`, `taxonomy.*`, `keywords.provenance`, `keywords.manual.*` and `keywords.variants.ask` methods take an optional `libraryId`; absent, they use the project's destination library (the first writable one on the path). A write to a read-only library fails with `read_only_library`; binding forms that are not keywords of the library fails with `keyword_not_in_library`. The project's own `vocabulary/*.jsonl` and `keywords/assertions.jsonl` are no longer read: existing project vocabulary data does not show until the migration runs. `vocabulary.migration.plan` / `.run` / `.cleanup` replace the ADR-0030 pair. A concept's id in a library is the project's when free there, else the library's next `C-nnnn` (proposals `P-nnnn`, written keywords `KA-nnnn`); each library lists what it took in `vocabulary/migrations.jsonl`, which is how a second run finds it again. A theme's references to project concept ids are rewritten to the id in the destination library; a reference to a part that went to another library is replaced by the keyword forms the destination has, or dropped, and the report lists each (`themeReferences`). `cleanup` moves the project's files to `vocabulary-migrated-<time>/` and refuses (`migration_incomplete`) while the plan shows anything that can still move. Leftovers that cannot move (forms of no library, records needing a read-only library, conflicts) are listed in the refusal and allowed with `acknowledgeLeftovers: true`, which also writes `leftovers.txt` into the archive.
**Implementation (2026-12-24):** the references are filtered by a preferred term with all its variants, beside the keywords chosen for the project (`LibraryFilters.tsx`, `library.sources` with `terms`).
**Implementation (2026-12-30):** places of the project do cite keywords, terms and themes now, unlike the first line says: a saved search is one (see [ADR-0039](0039-derived-sqlite-index-for-vocabulary-and-project-keywords.md)).
**Supersedes:** [ADR-0030](0030-one-notes-space-tagged-by-vocabulary-and-free-tags.md) decision 10, its first two bullets ("the library keeps only keywords"; "a vocabulary has a scope: project-local or shared")
**Related:** [ADR-0009](0009-named-libraries-with-resolution-path.md) (named libraries, resolution path, read-only libraries), [ADR-0011](0011-authors-institutions-and-keywords.md) (keywords, normal forms, review queue), [ADR-0027](0027-library-query-port.md) (qualified references), [ADR-0013](0013-desktop-workbench.md) decision 25 (Library side panel)

## Context

ADR-0030 decision 10 kept only the printed keywords in a library and put every judgement in the project: preferred terms (concepts), equivalences, the taxonomy and its themes, theme assignments, the review queue and its decisions. Its reason was that one library can serve projects in different fields, where a word means different things.

The maintainer reversed that on 2026-10-30: *"las palabras claves son de la biblioteca y son independientes del proyecto, porque son datos intrínsecos de la biblioteca, y eso aplica también a las taxonomías. Ahora puede haber selección de esas palabras claves para el proyecto que el usuario considere importantes."* Grouping the variants of a keyword and classifying the sources of a library describe the library's literature, so every project that reads the library should see the same result. What a project adds is a choice: which of those keywords, terms and themes matter to this investigation.

## Decision

1. **A library owns its vocabulary.** Next to its sources, a library holds:
   - the keywords of its sources as printed, with their normal forms (as before);
   - the keywords a person wrote and the inferred keywords a person accepted (ADR-0011 decision 4);
   - its preferred terms (the groupings of variants);
   - its taxonomy and its themes (no versions, only a change log: [ADR-0040](0040-taxonomy-has-no-versions-only-a-change-log.md));
   - the theme assignments, and the review queue with its proposals and decisions.

   These are plain append-only files inside the library (ADR-0002), each decision carrying who made it and when. Every project that reads the library sees the same vocabulary.
2. **Each library is separate.** When a project reads several libraries, their vocabularies are not merged. Keywords and Taxonomy show one library at a time; "All libraries in the path" lists the keywords of every library, each marked with its library. Two libraries may group the same words differently, and both stay as they are. A preferred term groups keywords of its own library only.
3. **A read-only library's vocabulary is read-only.** A project may read it, filter by it and select from it, but cannot create, edit or delete a keyword, a preferred term or a theme in it, nor accept or reject its proposals. Those controls are shown disabled with the reason in words (ADR-0009, `share` and access policy).
4. **A project keeps a selection, which is not shared.** From the universe of the libraries on its path, a project selects the keywords, preferred terms and themes that matter to the investigation. A selected item is referred to by its library and its id (qualified reference, ADR-0027). The selection lives in the project and is never written to a library. It is used to:
   - tag notes: a note's vocabulary tags come from the project's selection (amends ADR-0030 decisions 2 and 10, third bullet);
   - build Discover queries and filter the Library.
   The existing "Add to project keywords" of a reference is the first way to select; the Keywords and Taxonomy views need their own control (a mockup is required: [the mockups are the specification](../../ARCHITECTURE.md#the-mockups-are-the-specification)).
5. **What the project cites is in the project, without being picked.** Decided by the maintainer, 2026-10-30: *"las palabras claves que sean citadas en algún lugar, o pertenezcan a un grafo de palabras que haya sido citado en el proyecto deben ser consideradas palabras claves de proyecto"*, and *"en cualquier lugar donde se pueda referenciar una palabra clave; si se referencia un grupo también, o una taxonomía, que las contengan"*. The project's keywords are therefore the union of:
   - the **selected** ones (decision 4), which a person adds and removes;
   - the **cited** ones: every keyword referred to anywhere in the project (a note's tag or link, a map or canvas node, a manuscript, a saved Discover search; a search that was only run does not count, [ADR-0039](0039-derived-sqlite-index-for-vocabulary-and-project-keywords.md), note of 2026-12-30), and every keyword contained in a referred preferred term, theme, taxonomy or saved keyword map.
   Example (the maintainer's): a taxonomy cited in a note brings every keyword of that taxonomy into the project. The keywords a taxonomy or a theme contains are those of its themes' **Includes** (and, for a preferred term in Includes, all its variants); Excludes only keep sources out and bring nothing in (maintainer, 2026-10-30).
   A cited keyword cannot be removed from the project while it is cited; the UI says where it is cited. The cited set is derived from the project's files on read (a derived index, ADR-0007), never stored as a selection, so deleting the citation removes it.
6. **Existing project vocabularies are migrated into their libraries.** A migration reads a project's `vocabulary/*.jsonl` and writes each record into the library it belongs to:
   - a preferred term goes to the library of its keywords; one whose keywords span several libraries is split per library, and the split is reported;
   - the taxonomy, its themes and assignments go to the project's destination library (the first writable library on the path);
   - proposals and decisions follow the forms they concern;
   - nothing is written to a read-only library; what cannot move is listed in a report.
   The migration has a plan step that changes nothing, runs only when a person asks, changes nothing when run again, and does not delete the project's files until a person confirms. It replaces `vocabulary.migration.*` of ADR-0030, which moved records the other way.

## Consequences

- Positive: the same library looks the same in every project; work spent grouping keywords and classifying sources is done once per library.
- Positive: a project's notes and searches use a short, chosen vocabulary instead of everything its libraries contain.
- Negative: two projects in different fields that share a writable library also share its groupings and themes. If they disagree, they need separate libraries.
- Negative: a refactor. Storage, server methods and the views move from project scope to library scope; methods gain a library argument and refuse writes to a read-only library.
- Neutral: the ADR-0030 idea of a shared vocabulary across projects is no longer needed: sharing a library shares its vocabulary.

## Compliance

Complies with ADR-0009 (a library is shared or independent by policy; read-only is honoured), ADR-0011 (normal forms, explicit equivalences, review queue, only a person accepts), ADR-0027 (qualified references) and ADR-0002 (plain files). Supersedes part of ADR-0030 decision 10 as stated above.
