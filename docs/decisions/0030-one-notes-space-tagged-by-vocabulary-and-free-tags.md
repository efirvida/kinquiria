# ADR-0030 — One notes space, tagged with the project's vocabulary and with free tags; association views are derived

**Date:** 2026-10-27
**Status:** Accepted (intent, 2026-12-10, acceptance review; decision 10 superseded; decisions 2, 4 to 9, 11 and 12 to build before the first version is released). History: Proposed (design only; the maintainer's description and answers, 2026-10-27)
**Implementation:** partial: decision 10's project-local vocabulary files are built (see *Implementation (2026-10-28)* at the end); the notes tags and the rest are not. `map.html` already shows tags on a note (`.tag` chips) and the origin legend (Free, Source, Claim, Cell). The Notes view is drawn in `docs/design/mockups/notes.html` (table and graph); the tag model and the vocabulary scope are not built.
**Note (2026-12-30):** the line above is of 2026-10-28. The scope of a vocabulary is that of [ADR-0038](0038-vocabulary-belongs-to-the-library-projects-select.md): it belongs to the library.
**Implementation (2026-12-24):** decisions 1 to 9, 11 and 12 are built, with the two changes of 2026-12-10; see *Implementation (2026-12-24)* at the end, which replaces the two lines below where they differ.
**Implementation (2026-12-10):** notes live in `.kinquiria/notes/` (`packages/core/src/layout.ts`); tags are built as text (`views/notes/NoteTags.tsx`, `packages/workbench-server/src/notes-tags.ts`), not by reference; notes are listed, read and edited in Maps and notes. Not built: the Notes page with table and graph, the proposed state of a tag, promotion.
**Supersedes:** — (amends where ADR-0011 puts concepts; see decision 10)
**Related:** [ADR-0013](0013-desktop-workbench.md) decision 8 (one notes system, links, derived index, maps) and decision 9 (vocabulary, taxonomy); [ADR-0011](0011-authors-institutions-and-keywords.md) (normal forms, concepts, review queue); [ADR-0009](0009-named-libraries-with-resolution-path.md); [ADR-0014](0014-agent-access-to-workspace-knowledge.md); [ADR-0029](0029-grounded-conversation-and-notes-from-answers.md)

## Context

Checked on 2026-10-27, after the maintainer recalled an earlier ADR for this:

- **ADR-0013 decision 8** says notes are one system for the whole project: Markdown files under `notes/`, free notes, reading notes, notes on a claim, a reference, a cell or a manuscript passage are the same kind of object, and links and backlinks sit in a derived index. It says nothing about tags or categories of notes. Its mind maps are JSON Canvas files a person builds by hand.
- **ADR-0013 decision 9 and ADR-0011** give the library a vocabulary: keywords by normal form, concepts, review queue where only a person accepts, and a versioned taxonomy of themes with states (proposed, confirmed, overridden, unstable) (versions and `unstable` superseded by [ADR-0040](0040-taxonomy-has-no-versions-only-a-change-log.md)). It classifies *sources*, not notes.
- **Today concepts live in the library**: `ConceptRecord` is written under `library/concepts` by `packages/library/src/concepts.ts`, so a library shared by two projects would share their concepts.
- Nothing connects the two. The note view draws tags, and ADR-0029 needs a tags field for a note made from an answer, but no record says what a tag is, where it comes from, or what the tags are for.

The maintainer's idea, as described: every note lives in one place whatever produced it; the keywords, themes, concepts and taxonomies that are registered and accepted are part of one tag system for classification, and free tags may exist beside them; with that, notes can be shown as mind maps or association clouds, as Obsidian does.

Load-bearing: notes are files that outlive the app; an index is derived and rebuildable; a person accepts vocabulary (ADR-0011); a note is not knowledge (ADR-0013 decision 8).

## Decision

1. **One place for notes.** Every note is a file under `notes/`, whoever or whatever produced it: a person writing, a reading note on a PDF passage, a note on a claim or cell, text taken from an agent's answer (ADR-0029), an Engram import. How it began is recorded in its front matter (`origin`, `anchor`) and is a property, not a folder. Folders are not categories.
2. **Two kinds of tag, one field.** A note's front matter has `tags`, and each entry is one of:
   - a **vocabulary tag**: a reference by id to a keyword, concept or theme that is registered and accepted in the vocabulary (ADR-0011, ADR-0013 decision 9). It is shown by the vocabulary's preferred label, and a rename or merge there follows through to the notes.
   - a **free tag**: the person's own text, with no registration.
   The two are told apart in the interface by more than colour (a mark or a label), and both are searchable the same way.
3. **Suggested tags are proposals.** A tag the agent suggests is shown as a proposal and becomes a tag when a person confirms it, as ADR-0013 decision 9 requires of vocabulary. A suggestion of a vocabulary tag that is not yet accepted is a suggestion of a keyword candidate, not a vocabulary tag. A note's tag has only these two states, proposed and confirmed; the *overridden* and *unstable* states of source theme assignments are not needed for notes unless notes become shared between people or projects (maintainer, 2026-10-27), and are then reconsidered.
4. **A free tag becomes vocabulary only through the review queue.** A free tag can be offered to the queue as a keyword candidate with origin "note tag"; a person accepts, rejects or binds it to a concept as in ADR-0011. After acceptance the notes that carry the text hold a vocabulary tag by reference. It is offered, never automatic, and a person may leave a tag free for good.
5. **Free tags are compared by normal form.** The deterministic layer of ADR-0011 (case, Unicode form, hyphen and punctuation, number) groups "S-N curve" and "s–n curves" for search and for the association view; the text the person wrote is kept.
6. **Association is derived, never stored.** The derived index of ADR-0013 decision 8 also holds the tags. From it the workbench computes:
   - **filters and clouds** in the Notes list: by vocabulary tag, free tag, concept, theme, origin and anchor;
   - **an association graph** of notes, like Obsidian's graph view, whose edges each say why they exist: a wikilink or backlink; a shared vocabulary tag or concept; a shared free tag; the same anchored source, claim or cell. Edge kinds are weighted and shown separately, and the view states how many notes it covers and how many have no edge (ADR-0011 decision 11: every derived count gives its denominator).
   The graph writes nothing and its layout is not stored; decision 12 says how it and its groups are computed.
7. **From a graph to a map is a person's act.** Selecting notes in the graph and making a map creates a JSON Canvas file with those notes embedded (ADR-0013 decision 8). Maps stay hand-authored files; the graph is a way to find what to put in one.
8. **Vocabulary pages list their notes.** A keyword, concept or theme shows the notes that carry it, beside the references that carry it, as a reference already shows "the notes on it" (ADR-0013 decision 9). Concept co-occurrence across notes is a derived query with its denominator.
9. **The agent reads tags and proposes them.** The search over notes (ADR-0014 decision 3) can filter by tag; adding or changing a note's tags by the agent is a proposal bound to the note's revision (ADR-0013 decision 4), never a direct write.

10. **Superseded in part by [ADR-0038](0038-vocabulary-belongs-to-the-library-projects-select.md) (2026-10-30): the vocabulary belongs to the library and a project keeps a selection.** Original text: **A project is one investigation, and its vocabulary is local to it by default; a vocabulary may also be shared.** Decided by the maintainer, 2026-10-27. A research project is one investigation whose results can be one article, several, a thesis, reports or data deliverables; everything those documents classify uses one vocabulary, so a project does not need to borrow another's. Two things follow.
    - **The library keeps only keywords.** A library holds the keywords of its sources as printed, with their normal-form grouping, because they are intrinsic to the sources. Concepts, equivalences, the taxonomy and its themes, theme assignments, the review queue and its decisions are judgements and are not stored in the library: one library can serve projects in different fields, and a word means different things in each. A project binds its concepts to keyword labels of any library on its resolution path (ADR-0009) by the label's qualified reference (ADR-0027).
    - **A vocabulary has a scope: project-local (the default) or shared.** A shared vocabulary is a named vocabulary that several projects declare they use, resolved like a named library (ADR-0009): a project lists the vocabularies it reads and their precedence, and says per vocabulary whether it may change it. Sharing is for the cases where it helps, such as a lab that classifies one literature the same way; nothing is shared unless the project says so. A tag, a concept or a theme from a shared vocabulary is referred to by the vocabulary's name and the item's id; a local one needs no name.
    - A vocabulary tag on a note (decision 2) refers to a concept, theme or accepted keyword of a vocabulary the project reads. A keyword becomes part of a vocabulary when a person accepts it there; the library's keyword is not changed by that.
    - This amends ADR-0011 and ADR-0013 decision 9, which store `ConceptRecord` in the library. The records and `concepts.ts` move out of the library into a vocabulary, as plain files, before vocabulary tags are built; where they go is decided at implementation. A migration for existing libraries is a task of its own. **Implementation (2026-10-28):** the migration exists as the server methods `vocabulary.migration.plan` (reads only) and `vocabulary.migration.run`, with no UI because no mockup draws a control for it; it runs only when asked, binds the normal forms of each library concept into a project concept, imports an approved library taxonomy only into a project that has none, reports what it skipped or found in conflict, never changes a library, and changes nothing when run again.
11. **Notes have their own view, with several representations over the same derived index.** The view lists every note of the project, whatever produced it (decision 1), and offers at least:
    - **Table:** one row per note, with where it lives (Free, Source, Claim, Cell), title, tags (vocabulary, free and proposed told apart), links and backlinks, the maps that use it, who wrote it (person or agent) and when it changed. Rows sort and the columns that make sense filter.
    - **Graph:** notes as nodes, related by their classifiers and links (decision 6), clustered by a classifier the person chooses (concept, theme, tag or where it lives), with each kind of edge switchable and a count of notes shown and of notes with no edge.
    - **Filters shared by every representation:** text search over title and body; vocabulary tag, free tag, concept and theme; where it lives; written by; anchored source, claim or cell; date. A filter set applies to the table and the graph alike. Further representations (a tag cloud, a timeline) may be added behind the same filters.
    - **Where it lives in the workbench (maintainer, 2026-10-27):** in the *Maps and notes* activity, as an *All notes* entry of its side panel that opens this view in the main area, because notes exist to build mind maps. The view therefore leads into maps: a note opens in a map, and notes selected in the table or the graph can start a new map (decision 7).

12. **The graph and its clusters are computed, never drawn by hand.** Positions and groups come from the derived index and are not stored.
    - **Graph model:** a weighted network built from the index, one node per note, one edge per reason of decision 6, each kind with its own weight, held as the `Network` of `networkanalysis-ts` (MIT, already adopted for bibliometric maps by ADR-0013 decision 9), so the project has one network library.
    - **Layout:** `GraphView` lays the notes out with `fcose` (compound-aware, so groups are containers), from a fixed seed so the same notes give the same picture. A person can drag a note for the session; nothing is saved.
    - **Two kinds of grouping, told apart in the interface:**
      - *By a classifier the person picks* (concept, theme, tag, where it lives): a grouping, with no algorithm. Notes with several classifiers appear under the first by a stated rule, and the view says how many notes have none.
      - *By connections*: community detection (Leiden, from `networkanalysis-ts`) over the weighted graph, with a resolution the person can change and a fixed random seed. A cluster is named from the vocabulary tags that dominate it, with its size shown; the name is a computed label, and a better name from the agent is a proposal a person accepts. A cluster is a view of the connections today, not a category of the vocabulary.
    - **Not included:** grouping by what the text means. That needs embeddings and waits for the gate of ADR-0018; k-means over vectors (for example `ml-kmeans`, MIT) is a candidate then, not now.
    - **Checked 2026-10-27, with the numbers of ADR-0013 decisions 9 and 15:** `networkanalysis-ts` 1.0.0 (MIT, last published 2022-08), `cytoscape` 3.34.4 and `cytoscape-fcose` 2.2.0 (MIT). Leiden took 81 ms for 300 nodes and 177 ms for 1,500 on a synthetic graph; the notes spaces expected here are smaller. `graphology` and `graphology-communities-louvain` were measured and are not used, to keep one network library. Speed on real notes is not measured.
    - **One graph view (maintainer, 2026-10-27).** The notes graph is not a graph of its own: it is the same `GraphView` as the keyword map and every other network (ADR-0013 decision 15), fed with notes as nodes, the edge kinds of decision 6 as edges, and the groups of this decision as its groups. It takes no engine option and draws nothing itself. The mind map (`map.html`) is not a data graph but an editable canvas of text, and stays on xyflow as decided there.
- **Engine (maintainer, 2026-10-27): Cytoscape.js through `GraphView`, as ADR-0013 decision 15 now says for every data graph.** The groups of this decision map to Cytoscape's compound nodes, so a group is a real container and a cluster is also told apart by colour and legend label. three.js is not used and a 3D mode is not part of this ADR. The notes graph can show its notes as points or as read-only cards (title, where it lives, tags), the same card template for every graph that shows notes.

## Open questions for the maintainer

- **Which vocabularies a shared scope may change.** Whether a project that reads a shared vocabulary may accept terms into it, or only read it, is left to the per-vocabulary setting in decision 10, with no default chosen here.

## Options considered

### Option A — A separate tag system for notes

- **Pros:** no coupling to the library.
- **Cons:** two vocabularies that disagree about the same word; a note on a source could not be found by the concept that source is classified under.
- **Rejected because:** the maintainer wants one classification system.

### Option B — Tags only from the registered vocabulary

- **Pros:** one clean vocabulary.
- **Cons:** a person must register a word before jotting a note; the review queue fills with passing thoughts.
- **Rejected because:** free tags cost nothing to keep and can be promoted later (decision 4).

### Option C — Folders by origin or topic

- **Pros:** familiar.
- **Cons:** a note belongs to several topics and has one origin; moving a file changes its meaning and breaks links.
- **Rejected because:** decision 1 makes origin a property.

### Option D — Store the association graph

- **Pros:** fast to draw.
- **Cons:** a second store that can disagree with the files.
- **Rejected because:** the index is derived (ADR-0007, ADR-0013 decision 8) and the graph is a query over it.

## Consequences

### Positive

- A note made from an answer, from a PDF passage or by hand is found and related the same way.
- The library's classification work (keywords, concepts, themes) reaches the person's own notes, and notes reach back to those pages.
- Associations are explained edge by edge, so a person can tell a real link from a shared common word.

### Negative

- Free tags drift (synonyms, typos); normal forms catch the deterministic cases only.
- A vocabulary tag held by reference makes a note depend on the vocabulary's records; a merge or a deletion there changes notes, and the note view must show a tag whose target is gone.
- A graph of a large notes space is hard to read; the density, edge weights and defaults are unmeasured. A community found by Leiden can change when a few notes are added, so a cluster's name and colour are not stable identifiers.
- Moving concepts out of the library is a migration of records that exist today (`library/concepts`), with its own risks and tests; until it is done, vocabulary tags cannot be built.
- A project that stops reading a library, or a shared vocabulary, keeps concepts and tags that no longer resolve; the views must show them as unresolved, not drop them.
- A shared vocabulary is a second source of truth for a word's meaning if a project also keeps a local one; precedence is declared, as for libraries, and unmeasured.

### Neutral

- ADR-0029's tags field and "Where it lives" classification follow from decisions 1 and 2 here.

## Reconsideration triggers

- A real notes space shows free tags are almost never promoted: drop the offer in decision 4.
- The graph does not help find anything on the maintainer's notes: keep the filters and clouds, drop the graph.
- Shared vocabularies turn out to cause projects to disagree or to block each other's changes: keep sharing as copy-on-import instead of a live reference.

## Compliance

Complies with ADR-0013 decisions 8 and 9 (one notes system; only a person accepts vocabulary) except where they place concepts, which decision 10 amends; with ADR-0009 (a library is independent or shared by policy), ADR-0011 (normal forms, denominators, review queue), ADR-0007 (derived index), and two rules of the first design: a note is not knowledge, and notes are files.

## Implementation (2026-10-28)

Decision 10's part "judgements live in the project, not in a library" is built for three kinds of record, as append-only plain files under `vocabulary/` in the project, folded on read, written under a lock, each decision carrying the person who made it:

- **Concepts**: `vocabulary/concepts.jsonl` (`packages/harness/src/vocabulary.ts`; `vocabulary.concepts.*` methods).
- **Proposals** to bind keyword forms: `vocabulary/proposals.jsonl` (`vocabulary-proposals.ts`; `vocabulary.proposals.*`, `vocabulary.proposal.*`). A procedure or a model only proposes; accepting is a person's act.
- **Taxonomy**: `vocabulary/taxonomy.jsonl` (`vocabulary-taxonomy.ts`; `taxonomy.*` methods and the Taxonomy view at `#/library/taxonomy`). A version is a full snapshot of the theme tree; editing a theme writes a new version and never edits an old one (superseded by [ADR-0040](0040-taxonomy-has-no-versions-only-a-change-log.md): no versions, only a change log); the reserved routes `none`, `other` and `unclear` are in every version and cannot be defined or changed; assignments are `proposed` by a deterministic rule (a keyword normal form or a concept in a theme's includes, none in its excludes), `confirmed` or `overridden` only by a person, and an assignment made under an older version counts as `unstable` (needs reassessment) until a person confirms it again under the current one (`unstable` removed by ADR-0040).

Not built: shared vocabularies and their scope setting (the second bullet of decision 10); the migration of existing `library/concepts` and `library/taxonomies` records (the library package still holds the older taxonomy records and code, and nothing reads them for the project); vocabulary tags and free tags on notes (decisions 1 to 9). The Taxonomy view can create and edit a theme through `taxonomy.theme.save`, and reorder or delete one through `taxonomy.theme.move` and `taxonomy.theme.delete` (with `taxonomy.theme.delete.preview` for the counts the dialog shows): each writes a new approved version, with no review step, and never edits an older one. Status stays *Proposed*: the decision as a whole is not implemented.

## Amendment: acceptance review (2026-12-10)

**Accepted as intent**, with these points settled by later records: decision 1's `notes/` is `.kinquiria/notes/` ([ADR-0067](0067-the-application-keeps-its-files-in-one-hidden-folder.md)); decision 10 is superseded by ADR-0038 and ADR-0040; a note's anchor is a reference (ADR-0063); tags stay text until the Notes page is built (ADR-0066 settlement 8).

**Changes to the decision, to build with the Notes page:**
1. Moving from text tags to tags by id binds only an exact match with an accepted term. Anything else stays a free tag and is listed for the person; a rename or a merge in the vocabulary must never change what a note says without an act of the person.
2. Clusters of the association graph are derived on each view and are never stored or named by the application; the view says they can change between two openings.

Accepted here means the design intent is accepted (README of this folder). By the maintainer's decision of 2026-12-10 ([ADR-0066](0066-first-version-scope.md), amendment of that date) the first version is released only when every accepted record is implemented: what this record lists as not built is work of the first version, done after the journey of ADR-0066 works.

## Implementation (2026-12-24)

- **The Notes page** (decision 11) is `views/notes/`, with the table, the graph and one set of filters. The graph's *Group by* says that the groups are worked out at each opening and can change.
- **Tags by id** (decision 2). A tag of the front matter that is exactly an item of the vocabulary is written `[[kw|term|theme:<library>/<id>|<words>]]`; every other one is plain text. A keyword is one word in any of its spellings, because its id is its normal form (ADR-0038); a term and a theme only as they are written. The words of the note stay in the tag, so a rename or a removal in the vocabulary changes nothing the note says: Details says what became of the tag, and the person takes the new word with a button. The tags a note had before are bound when the person next edits them, or accepts the tag in the queue.
- **Free tags** are listed after the vocabulary's in the filters, under *Your own tags*. One that is only like a word of the vocabulary says so in Details.
- **The proposed state** (decisions 3 and 9): the agent's tool `note_suggest_tags` writes `.kinquiria/proposals/note-tags.jsonl` and never the note. The person accepts or rejects each in Details. A suggestion goes when the words of the note change; a rejected one is not asked again.
- **Promotion** (decision 4): *Add “x” to the vocabulary…* sends the tag to the review queue of the library (`vocabulary/tag-proposals.jsonl`). Accepting makes it a keyword of the library and of the project and ties the notes that have it; undoing withdraws the keyword and frees them.

## As built, 2026-12-30

- **The agent filters by tag** (decision 9): `workspace_search` takes `tags`, with words or without them, and gives the notes that have all of them. A tag is the same however it is written, and one of the vocabulary is found by its words.
- **"Anchored source, claim or cell" (decision 11) has no filter of its own.** "Belongs to" filters by the kind, and the search finds the notes of one source, cell or file by its name, for the name of the place is searched with the text. A list of every source in Filters would be longer than the notes.
