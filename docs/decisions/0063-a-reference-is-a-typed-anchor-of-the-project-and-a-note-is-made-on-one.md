# ADR-0063 — A reference is a typed anchor that belongs to the project; a note is always made on one

**Date:** 2026-11-04
**Status:** Accepted (2026-11-25, the owner asked to close the notebook ADRs; built and verified). History: Proposed (the owner's description of 2026-11-04; the architecture and "one file per reference" confirmed by the owner the same day; design only, nothing built, the set of types to be confirmed)
**Implementation:** step 1 built (2026-11-04): the types (with `note`), checks, the note file format and identity in `packages/core/src/reference.ts`, with tests. Step 2 built (2026-11-04) for the two producers that exist: PDF annotations (`source-passage`, `library/src/annotations.ts` `annotationToNote`/`noteToAnnotation`) and notebook notes (`note`, `cell`, `figure`, `table`, `workbench-server/src/notebook-notes.ts`) are written and read only as core notes, with `origin.actor` (`human:<user>`, one helper `person.ts`) and `origin.project`; no note is written without them. The old formats are not read (the owner: the old annotations were test data). *Make a reference* from a kept notebook output is built (`ReferenceDialog.tsx`, the dialog of `notebook-note-artifact.html`, whose copy now says Notes). Step 2 finished (2026-11-24): `references.create` is the one method that makes a note. Its params are a union told apart by `from`: `answer` (a grounded answer: sessionId/messageId/type answer|source-passage|note), `notebook` (an `anchor {notebook, cellIndex, output?, artifact?}` plus title/text/tags; the type note/cell/figure/table follows from the anchor) and `pdf` (what a PDF annotation takes: kind, anchor, text, colour, tags); the result is `{id, path, title, existing}` and, for `pdf`, the `annotation`. Origin, actor and project are still set in the one helper (`person.ts`). `notes.create` and `annotations.create` are removed; `annotations.list/update/delete` stay (reading and editing are not making). Reversible: the three branches are separate services behind the one dispatch. Not built: an agent producer, the library location of public notes. Steps 3–4 not built. No mockup draws a reference, its types or their renders; per CLAUDE.md rule 1 the UI waits for the owner's mockup.
**Supersedes, when accepted:** the meaning of "Make a reference" in [ADR-0043](0043-notebook-provenance-jobs-and-environment-state-not-built.md) (a reference made in the library) and decision 8 of [ADR-0062](0062-the-notebook-as-a-workplace-dock-variables-completions-notes-and-kept-outputs.md).
**Amends:** [ADR-0009](0009-named-libraries-with-resolution-path.md) (a library record stays qualified by its library; a *reference* is no longer that record), [ADR-0030](0030-one-notes-space-tagged-by-vocabulary-and-free-tags.md) decision 1 (anchor is now a reference).
**Related:** [ADR-0013](0013-desktop-workbench.md) decision 8 (one notes system), [ADR-0038](0038-vocabulary-belongs-to-the-library-projects-select.md) (keywords are the library's; projects select), [ADR-0006](0006-structural-locators.md) (locators), [ADR-0016](0016-ledger-and-code-harness.md) (nothing here is a claim).

## Context

Checked 2026-11-04:

- A note is already one kind of object in `notes/`, anchored (notebook, cell, output, run) in its front matter (ADR-0013 D8, ADR-0062 D6).
- "Reference" has meant a library record, qualified by its library (ADR-0009). That is why *Make a reference* from a notebook output stayed unavailable: the library cannot take one by hand, and it should not.
- The manuscript renders one thing for a citation: `{{cite:<sourceId>}}` becomes `[@id]` and only for sources in the library (`packages/writing/src/writing.ts`).

The owner's description (2026-11-04):

- References are intrinsic to the **project**, not the library. One article can have different references in different projects.
- Like keywords, their meaning may be shared between projects, but they are independent of the library.
- Like notes, they must be creatable from anywhere in the interface, including an agent's answer.
- There is no distinction between a note and a reference: a note made from content anywhere is always anchored to a reference, and that reference may or may not be used later.
- References have **types**, so that a manuscript can render each type differently.

## Decision (proposed)

1. **A reference is a pointer to content, owned by the project.** It names what it points at (an anchor: a passage or page of a library source by structural locator, a cell output or kept artifact, an agent answer, a file, a URL) and says where it was made. It is not a library record and carries no `library_id` of its own; when the anchor is a library source, it holds that source's qualified id as the target.
2. **A note is made on a reference.** Making a note from anywhere creates its reference at the same time; the reference exists whether or not the note is kept or the reference is ever cited. "Make a reference" and "Make a note" are the same act from the person's side; the note's front matter `anchor` becomes the reference id.
3. **A reference has one type.** The type fixes what its anchor is and how a manuscript renders it. Proposed first set, to be confirmed: `source-passage` (quote or page of a library source; renders as a citation with its locator), `figure` and `table` (a kept artifact; renders as the file with caption and a back-pointer to the run), `cell` (code and its run; renders as a listing or a pointer), `answer` (agent text; renders only as quoted, attributed to the agent and not as evidence), `file`, `link`. The set is data, extendable without changing the notes.
4. **Rendering is by type.** `{{cite:<referenceId>}}` resolves the reference and uses its type's renderer; an unknown or drifted reference is a render problem as today (`entity_unknown`, `artifact_drifted`). A reference to a library source still feeds the bibliography.
5. **Using a reference is separate from making it.** A manuscript citing a reference is "using" it; no citation is created by making one. A reference is not a claim and does not touch the ledger ([ADR-0016](0016-ledger-and-code-harness.md)).
6. **Shared meaning without the library.** Like keywords, references may be offered across projects as a selection (same anchor, own project copy); the exact mechanism is open (see below).

## Amendment (the owner, 2026-11-04, later the same day): a note and a reference are one model

*"Una nota y una referencia deberían ser el mismo modelo; la diferencia está en cómo se usa: si la nota es referenciada o no."* This replaces "one file per reference" below (decisions 2, 9 and 11 as first written):

- **One file, the note.** Each one is `notes/<slug>.md`; its front matter is the reference (`id: R-<id>`, `type`, `title`, `tags`, `created`, `origin`, `anchor`; bare scalars as text, the rest as JSON, which is YAML flow), and its body is the person's words, possibly empty (a highlight). There is no `references/` folder.
- **A note is a reference when a manuscript cites it.** That is derived from the index (decision 12), never stored.
- **A free note has type `note`** and an empty anchor; it can be cited too, and renders with its own words. It is never the same reference as another note (its identity is its id).
- **The two objections to one file are answered by the index and the fingerprint:** deleting a cited note is warned about from the index ("cited in …"); two notes on one passage are two references with the same fingerprint, grouped, not duplicated.
- Built in core as `formatNote` / `parseNote` over the same `Reference` type.

## Amendment (the owner, 2026-11-04): private and public notes, and who answers for one

*"Las anotaciones de la biblioteca pueden o no ser públicas para los demás proyectos que utilicen la biblioteca … solo el que publicó la nota tiene responsabilidad sobre ella … preparar el sistema para multiusuario."*

- **Visibility is where the note lives, not a flag.** Private (the default): the project's `notes/`. Public: `<library root>/notes/`, same file format, seen by every project that reads that library. A flag would make every project search every other project for public notes, which it cannot know; the library it already reads.
- **Only a note on that library's content can be public:** a `source-passage` whose target is a source of that library. A cell, an answer or a project file belongs to its project.
- **Publishing and making private are explicit acts** that move the file. A read-only library (ADR-0009) takes no public notes.
- **The publisher answers for a public note.** Only the project that published it (and, with several users, its actor) changes or withdraws it; any other project may cite it, or copy it into its own `notes/` to change it, and the fingerprint (decision 13) says both point at the same thing.
- **Ready for several users without rewriting files:** `origin` carries `actor: { id, session? }`, the shape every library record already uses (`human:<name>` today; an agent with its session), and `project`, the `project.id` of `project.yaml`. With one user nothing checks the actor yet; with several the same fields decide who may change a note. Built in core (`Origin`).
- Not built: the library location, publishing, the ownership check and their UI (needs a mockup).

## Architecture (the owner confirmed, 2026-11-04; storage amended above)

Checked before: three producers already write anchored notes, each with its own anchor format. PDF annotations put theirs in `@kinquiria/library` (`annotations.ts`, `PdfAnchor`). Notebook notes put theirs in `workbench-server/notebook-notes.ts`. `notes.create` takes a notebook-only anchor. The library owning a note format is the coupling this ADR removes.

7. **The domain is in `@kinquiria/core`, pure.** `Reference` (`id`, `type`, `anchor`, `origin`, `createdAt`) and an `Anchor` union by type, built on the ADR-0006 `Locator`. The `PdfAnchor` moves out of the library and becomes the anchor of `source-passage`. Formatting and parsing the file live here, with no I/O.
8. **Types are a registry.** Each `ReferenceType` says how its anchor is validated, resolved and rendered. A new type is a new entry; notes and manuscripts do not change.
9. **Three ports.**
   - `ReferenceStore`: ~~one file per reference, `references/R-<id>.json`~~ the note files under `notes/` (amendment above). Its disk adapter is in `workbench-server`, through `workspacePath`. A reference outlives its notes, several notes can share one, and a manuscript cites it without depending on any note.
   - `AnchorResolver` per type: the library resolves source passages, the notebook resolves cells and artifacts, the agent resolves its transcript. The library is one target among others, not the owner.
   - `ReferenceRenderer` per type and output format, in `packages/writing` (decision 4).
10. **One server method makes them all.** `references.create({ type, anchor, note? })` with the event `references.changed`. The PDF viewer, the notebook, the agent's answers and any later producer go through it. The three current paths move to it one at a time, and their existing notes are migrated (their `anchor` becomes a reference file plus `reference: R-<id>` in the note).
11. **A note points at its reference.** Its front matter carries `reference: R-<id>`. For the person it is one act; on disk it is two files.
12. **Uses are derived.** The workspace index (`harness/workspace.ts`) adds references and their uses (which notes carry them, which manuscripts cite them). Nothing new is stored for that.
13. **Shared meaning between projects without a shared store.** A stable fingerprint, the hash of the type and the normalized anchor, lets two projects recognise the same reference, as keywords are grouped by normal form. Each project keeps its own file. This replaces open question "copy or link": it is a copy, recognised by fingerprint.

**Order of work:** (1) types and file format in core, with tests; (2) store and `references.create`, migrating the three producers; (3) the renderers in writing; (4) UI, after the owner's mockup.

## Open questions for the owner

- The first set of types, and which of them a manuscript must render in a way different from a citation.
- Whether the existing library "References" view keeps its name, since it shows library records and not these.

## Consequences

- Nothing in the library changes. The cost is a new project-level object, a migration of notes' `anchor`, and a type-aware renderer in `packages/writing`.
- "Make a reference" in the notebook becomes buildable once the owner supplies a mockup (rule 1).
