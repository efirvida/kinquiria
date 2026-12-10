# ADR-0058 — Excluding a reference from a library, discarding a waiting document, deleting both

**Date:** 2026-11-02
**Status:** Accepted (2026-11-24, the owner approved the audit). History: Proposed (the owner's request L137: wherever a reference with a PDF appears there is a button to open and review it; in a library it can be excluded or deleted; outside a library it can be included).
**Implementation:** phase A (server, this record, tests) of `odd/tasks/library-source-types-keyword-groups.md` T88: `packages/library/src/exclusions.ts`, the `discard` and excluded-document parts of `packages/library/src/import-inbox.ts`, `library.source.exclude`, `library.source.delete` and `imports.discard` in `packages/workbench-server`. Phase B is built (amended 2026-11-24): the buttons and confirmation text are in `packages/workbench-app/src/renderer/views/library/RemoveMenu.tsx` and `ImportsInbox.tsx`, with the journey in `tests/ui/src/library-remove.spec.ts`.
**Supersedes:** —
**Related:** [ADR-0005](0005-canonical-bibliographic-ingestion.md) (records are retained, never rewritten); [ADR-0009](0009-named-libraries-with-resolution-path.md) (named libraries, `read_only`); [ADR-0010](0010-acquisition-and-enrichment.md) (content-addressed assets, values are dated assertions); [ADR-0011](0011-authors-institutions-and-keywords.md) (keywords are declared labels); [ADR-0056](0056-pdf-reader-and-annotations.md) (annotations belong to the project); [ADR-0057](0057-editing-accepted-references.md) (a person's edit is an append-only record, originals stay)

## Context

Documents to review have a *Discard* control that is drawn disabled because no server method exists, and a reference already in a library cannot leave it. The owner wants three acts, wherever a reference with a PDF is shown: **include** a waiting document (`imports.promote`, already built), **exclude** a library reference (back to Documents to review, reversible), and **delete** it for good.

What the records already say, checked before deciding:

- A library is committed through the ledger; its records are "retained revisions and append-only event history" (ADR-0005), a person's change is "an explicit related record, never a rewrite" (ADR-0005, ADR-0057), a value is "appended and never rewritten" (ADR-0010).
- The documents to review are `<project>/.workbench/imports/documents.jsonl`, plain append-only JSON Lines folded into the current documents; a PDF's bytes sit in the same content-addressed layout a library uses, rooted in that folder (`library/blobs/<aa>/<sha256>`). They are the project's derived data and never part of a library.
- A library with `read_only: true` refuses writes (ADR-0009, `read_only_library`).
- Annotations and notes are files in the project's `notes/` carrying the library reference they belong to; "deleting an annotation deletes its file" and they are never part of the shared library (ADR-0056).
- The ledger already answers what rests on a source: `impact(sourceId)` lists the claims, artifacts and questions that need reassessment, and the evidence links that name it; a retraction is an event, and dependants become *stale*, not false (`packages/ledger`, `LibraryCatalog.affectedCurrentUses`).

ADR-0005, 0009, 0010, 0011, 0056 and 0057 agree with each other on all of this. **No two ADRs disagree**; the points where the request needed a choice are decisions 3, 6 and 8.

## Decision

1. **Exclusion is a record of its own, and the source is not touched.** `library/exclusions/EX-nnnn.json` in the library the reference belongs to, committed through the ledger as its own transaction (event `library.exclusion.v1`, agent = the person), one record per act:

   ```json
   { "recordVersion": 1, "id": "EX-0001", "sourceId": "S-0001", "op": "exclude",
     "actor": { "id": "human:eduardo" }, "ts": "2026-11-02T10:00:00Z",
     "reason": "off topic", "inboxId": "D-0007" }
   ```

   `op` is `exclude`, `restore` or `delete`; `reason` is optional free text (the person's words, never required); `inboxId` is the waiting document. The source, version, asset, author and authorship records, the person's edits (`source-edits/`) and the ledger's claims are never opened for writing or removed.

2. **The latest act decides what the reading view shows.** `loadCatalogState` lays the acts in force over the loaded records (`foldExclusions`, after `foldSourceEdits`): a source whose latest act is `exclude` or `delete`, and every record that belongs to it (descriptors, acquisitions, versions, assets, authorships, citation edges to or from it, mentions and pending entries of its versions), is absent for every reader. The table, the detail, retrieval, bibliometrics, the keyword index, the Document types tree and admission therefore need no change, and `library.sources` / `library.source` stop returning it (`library.source` answers `not_found`). The state also carries `exclusions`, so the acts stay readable.

3. **Exclude goes back to Documents to review with everything it had.** `library.source.exclude {qualifiedRef, reason?}` writes, in this order, (a) a waiting document in the inbox (`D-nnnn`, event `import` carrying `excludedFrom {libraryId, sourceId, exclusionId, by, ts, reason?}`) holding what the reference says now (the person's edits laid in: title, authors, year, container, identifiers, abstract, volume, pages, publisher, entry type) and its declared keywords, plus the exact bytes of its PDF in the inbox's blob store, and then (b) the `exclude` record in the library. The document first, so a failure between the two writes leaves a document and a reference still in the library, never a reference nobody lists. The library keeps its own copy of the PDF and the text extracted from it: the reference can come back whole. `imports.list` lists the document as `waiting` with `excludedFrom {libraryId, sourceId, qualifiedRef, exclusionId, by, ts, reason?}`. **Where the reference has claims, evidence links or notes that rest on it, exclusion is not refused** (it is reversible and rewrites nothing the ledger holds); the result carries `dependants {claims, artifacts, questions, evidenceLinks, notes}` so the UI can warn in words. A read-only library refuses (`read_only_library`) and nothing is written.

4. **Include after exclude restores the same source.** `imports.promote {id, libraryId}` on a document whose `excludedFrom.libraryId` is that library, and whose exclusion is still the act in force, writes a `restore` record instead of admitting anything: the same source id comes back, with its edits, its keywords, its PDF and its history (`library.source.history` still lists every edit). What the person typed in the waiting document (`imports.update`) is recorded as an ordinary edit of the restored reference (ADR-0057). It is refused with `duplicate`, naming the holder, when another reference of that library or another waiting document took the DOI or ISBN meanwhile (the same refusal `imports.update` gives). Promoting the document into a **different** library is the ordinary admission there (a new source id); the exclusion in the first library stays in force.

5. **Discard removes a waiting document for good.** `imports.discard {id}` appends a `discard` event to `documents.jsonl` (the log keeps the fact: who, when), after which the document is not listed and its id is never given again. Its PDF copy is deleted from disk, **unless another listed document names the same bytes** (the store is content-addressed, so two documents of the same file are one file); the result says whether the bytes went (`bytesDeleted`). The document's import key stops holding the file, so the same file, DOI or entry can be imported again and is a new document, with no `duplicate` against the discarded one. A document already promoted into a library is refused (`rejected`: exclude or delete it from there).

6. **Delete is exclude then discard, and the ledger is not bypassed.** `library.source.delete {qualifiedRef, confirm}` requires `confirm: true` (`invalid_params` otherwise; the UI asks the person to type the confirmation text, the server only checks the flag). It refuses a read-only library, and **refuses with `has_dependants` when the ledger rests on the reference** (a claim, an evidence link, an artifact or a question reachable from it), naming them in the message: such a reference is retracted in the ledger and its dependants settled first, or it is excluded instead. Otherwise it excludes (decision 3), writes a `delete` record in the library (terminal: no `restore` follows, the records stay on disk), removes the library's own copies of the PDF and extracted text except bytes an asset record of a source still in the library names, and discards the document (decision 5). Deleting never writes a ledger retraction itself: retraction says a source is *withdrawn*, which is a scientific statement the person makes separately. `imports.discard` of a document that is an excluded library reference is the same act (`deletedFromLibrary: true`) and has the same refusal.

7. **The person's notes are never deleted.** Annotations and notes on the reference's PDF belong to the project (ADR-0056). Exclude lists them in `dependants.notes`; delete and discard list them in `keptNotes {id, notePath}`. No note file is rewritten: that a note's source is **no longer in the library** is derived by the client (the note's `ref` names a reference `library.source` does not return), not stored in the note.

8. **Choices, stated.** (a) The result of an exclusion with dependants is a warning, not a refusal, because it is reversible; delete and discard refuse. (b) Keywords a person added as `manual` assertions to the reference (ADR-0011, `vocabulary/assertions.jsonl`) stay in that file and are not moved: after an exclusion they name a reference the library no longer lists. (c) Library bytes of a deleted source are removed although the asset record that pins them stays (ADR-0010): reading them answers "asset not stored", which no reader of a hidden source reaches. (d) A library shared with other projects is excluded from for all of them, as an edit is; only `read_only` protects it. (e) A folder import never sees an excluded reference as known: its bytes or DOI are new again while it waits, which the restore check in decision 4 turns into a `duplicate` rather than a second source.

## Alternatives considered

- **Delete the source's files.** Rejected: it destroys what the import and the provider said (ADR-0005, ADR-0010) and breaks claims that name the source id; an exclusion record gives the same reading view and can be undone.
- **A `hidden` flag written into the source record.** Rejected: it rewrites a record (ADR-0005, ADR-0057), and cannot say who, when or why.
- **Hold the excluded source only in the inbox and remove it from the library.** Rejected: ledger entities cannot be removed, and the reference could not come back as the same source id with its edits.
- **Refuse exclusion while anything depends on the reference.** Rejected: exclusion rewrites nothing the dependants stand on, and the person must be able to take a reference out of sight; the dependants are named instead.
- **Mark the person's notes as "source no longer in the library" by rewriting their front matter.** Rejected: the notes are the person's files (ADR-0056); the state is derived from the reference.

## Consequences for the UI (phase B)

Wherever a reference with a PDF shows, *Open PDF* opens the reader. In a library: *Exclude* → `library.source.exclude`, then say where it went and offer *Undo* (`imports.promote` of the returned `id` into the same library); *Delete…* asks for the confirmation text and calls `library.source.delete {confirm: true}`. In Documents to review: *Add to library…* → `imports.promote` (a document with `excludedFrom` shows *Excluded from <library>* and restoring it is the same button); *Discard* → `imports.discard`, after a confirmation. Errors to handle: `read_only_library`, `has_dependants` (message names claims and evidence), `duplicate` (a restore blocked by an identifier), `not_found`, `rejected` (a promoted document cannot be discarded), `invalid_params` (`confirm` not true). Events: `library.changed {libraryId}` after every act.

## Corrections (2026-12-10)

Found by the audit of this date against the code and the later records. The text above is kept as history.

- "Discard is drawn disabled because no server method exists": `imports.discard` and its controls are built.
- `<project>/.workbench/imports/documents.jsonl` is `.kinquiria/imports/`, and annotations are in `.kinquiria/notes/` (ADR-0067).
