# ADR-0063 — A reference is a typed anchor that belongs to the project; a note is always made on one

**Date:** 2026-11-04
**Status:** Proposed (the owner's description of 2026-11-04; design only, nothing built, types and file shape to be confirmed)
**Implementation:** none. No mockup draws a reference, its types or their renders; per CLAUDE.md rule 1 the UI waits for the owner's mockup.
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

## Open questions for the owner

- The first set of types, and which of them a manuscript must render in a way different from a citation.
- Whether sharing between projects copies the reference or links it.
- Where they live in the project: one file per reference under `references/` (like `notes/`) or inside the note's front matter.
- Whether the existing library "References" view keeps its name, since it shows library records and not these.

## Consequences

- Nothing in the library changes. The cost is a new project-level object, a migration of notes' `anchor`, and a type-aware renderer in `packages/writing`.
- "Make a reference" in the notebook becomes buildable once the owner supplies a mockup (rule 1).
