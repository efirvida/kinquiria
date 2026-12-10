# ADR-0057 — Editing a reference that is already in a library: a person's assertion on top of what was read

**Date:** 2026-11-02
**Status:** Accepted (2026-11-24, the owner approved the audit). History: Proposed (the owner's request L129: "conectar el editor de metadatos en las referencias ya aceptadas, porque es posible que yo quiera modificar o agregar mas metas, y esto no es posible actualmente").
**Implementation:** phase A (server, this record, tests) of `odd/tasks/library-source-types-keyword-groups.md` T81: `packages/library/src/source-edits.ts`, `library.source.edit` and `library.source.history` in `packages/workbench-server`. Phase B is built (amended 2026-11-24): the editor on the reference detail and the double-click modal are `AcceptedReferenceEditor` in `packages/workbench-app/src/renderer/views/library/ReferenceEditor.tsx` (used by `ReferenceDock.tsx`; `LibraryTable.tsx` opens the metadata modal on a double click when the reference has no PDF), with the journey in `tests/ui/src/library-edit.spec.ts`.
**Supersedes:** —
**Related:** [ADR-0005](0005-canonical-bibliographic-ingestion.md) (records are retained and never rewritten); [ADR-0009](0009-named-libraries-with-resolution-path.md) (named libraries, `read_only`); [ADR-0010](0010-acquisition-and-enrichment.md) (a value is a dated assertion with its provenance); [ADR-0011](0011-authors-institutions-and-keywords.md) (a person is never merged on a name; keywords are declared labels, a keyword a person writes is `manual`); [ADR-0027](0027-library-query-port.md) (one source view for every reader); [ADR-0038](0038-vocabulary-belongs-to-the-library-projects-select.md) (`vocabulary/assertions.jsonl` is per library)

## Context

The metadata editor (`ReferenceEditor`, 14 fields marked *From the file*, *From the record*, *Typed by you*, *Not read*) exists only for Documents to review: `imports.update` edits a waiting document. Once a document is promoted, its reference cannot be edited at all, although a person will want to correct a title, add the volume and pages, or type the ISSN a provider did not know.

What the records already say:

- A source, its versions and authorships are the import's record: ADR-0005 keeps them as read, and a correction is "an explicit related record, never a rewrite".
- A value from a provider is "an assertion of one provider at one time, appended and never rewritten" (ADR-0010); the same shape fits a person.
- A typed title and DOI for an unidentified file is already a person's assertion kept beside the records (`library/folder-import-actions/FA-n.json`, committed through the ledger) and laid over the read view (`overlayTypedIdentifications`), marked `typed` (ADR-0027, S14).
- `imports.update` validates a typed value, refuses a DOI or ISBN another record holds (`duplicate`, naming it) and marks only the fields whose value differs from what was read.
- A library with `read_only: true` refuses writes (`read_only_library`).
- A keyword a source declares is never rewritten; a keyword a person writes is a `manual` line of the library's `vocabulary/assertions.jsonl` (ADR-0011 decision 4, ADR-0038), which refuses a form that is already written.

ADR-0005, 0009, 0010, 0011, 0027 and 0038 agree with each other on all of this. Where the request and an ADR differ, it is stated in decision 9 and the ADR is followed.

## Decision

1. **An edit is a new, append-only record by the person.** `library/source-edits/SE-nnnn.json` in the library the reference belongs to, committed through the ledger as its own transaction (event `library.source-edit.v1`, agent = the person), one record per edit:

   ```json
   { "recordVersion": 1, "id": "SE-0002", "sourceId": "S-0001", "by": "person",
     "actor": { "id": "human:eduardo" }, "ts": "2026-11-02T10:00:00Z",
     "changes": [ { "field": "year", "from": "2019", "to": "2001" } ] }
   ```

   `from` is what the field said just before the edit (`null`: nothing), `to` what it says now (`null`: a person cleared it). The source, version, author and authorship records a provider or the file produced are never opened for writing. A second edit of the same source is a second record; both stay.

2. **The edited value wins in the read path, once.** `loadCatalogState` lays the edits in force over the loaded records (`foldSourceEdits`, the way concept decisions are laid over concepts), so the library query port (`sourceView`), the detail, retrieval, the bibliometrics, the keyword index and admission all read the edited value without knowing about edits. The latest change of a field wins. The raw records stay on disk; the history is the way back.

3. **The fields are the inbox editor's fields, with its validators.** `title`, `authors`, `year`, `container`, `doi`, `isbn`, `issn`, `url`, `abstract`, `volume`, `pages`, `publisher`, `entryType`, and `keywords` (decision 8). The values are checked by `validateInboxEdits`, the function `imports.update` uses (title not empty, year four digits, DOI/ISBN/ISSN valid and normalized, URL http or https). Adding a field the record lacks and changing one it has are the same operation. How a field lands in the records, when folded: `title` is the source's title; `doi`, `isbn`, `issn`, `url` replace the source's assertion of that scheme (origin `person:<edit id>`); `year`, `container`, `abstract`, `volume`, `pages`, `publisher`, `entryType` are set on every version of the source (a year replaces the whole `issued` date); `entryType` also sets the source's work kind (BibTeX and CSL types: article, book, chapter, dataset, software, preprint, otherwise other) so the Document types tree and the bibliometrics follow; `authors` replace the authorships of the source on one version, reusing the source's own author record when the name is the same and otherwise making a new one, never merged with another person on a name (ADR-0011 decision 5).

4. **Clearing is an explicit act.** `library.source.edit` takes `fields` (values to set) and `clear` (names to remove). An empty value in `fields` is refused (`invalid_params`: "… is empty; to remove it, clear it explicitly"); a field both set and cleared is refused; the title cannot be cleared. A cleared field reads as absent, and its history entry says who cleared it and what it said.

5. **The mark is per field.** `metadata.typed` (and the table row's `typed`) lists the fields whose value a person changed from the original, with the actor and the time of the latest edit. A field edited back to the original value is no longer typed. The list uses the field names of the editor, plus `keywords`; the UI draws *Typed by you* (TypedChip) for each. A title or DOI typed for an unidentified file keeps its mark, and a later edit of the accepted reference outranks it.

6. **The history is listable.** `library.source.history` returns every edit of one reference, oldest first, one entry per field: `editId`, `field`, `from`, `to`, `actor`, `at`. The first entry of a field holds the value the provider or the file stated, so the original is always readable. No view of it is drawn yet.

7. **A read-only library refuses, with the reason.** `read_only_library`: "library X is read-only: its references cannot be edited. Copy the reference into a library you can write to, and edit the copy". Nothing is written. A DOI or ISBN another source of the path (or a waiting document) holds is refused with `duplicate`, naming it as `imports.update` does: `DOI <value> already belongs to <library> as <qualified ref>`; the reference's own identifier is never a collision. After an edit the old identifier is free and the new one is held; a later import of the old one is a new record.

8. **Keywords stay declared labels (ADR-0011).** A source's declared keywords are never rewritten, so the editor cannot remove one, and `keywords` cannot be cleared. A keyword the person types that the reference does not already print is written as a `manual` assertion of the library (`vocabulary/assertions.jsonl`) attached to the reference's qualified ref, by `recordManualKeyword`, in the same request. The Keywords view counts it as `manual`, once; `library.sources` rows keep listing only the declared labels, because the Keywords view reads them as `extracted`; `library.source` lists declared then added keywords. The normal form of a keyword is unchanged, so grouping by normal form is unaffected. A form the library already holds elsewhere is attached the same way (decision 9, changed 2026-11-02); only a form this reference already has is refused.

9. **A keyword the library already holds can be attached to this reference.** *(Changed on the owner's request, 2026-11-02; it first said that ADR-0011/0038 allow only a new keyword, which made the common case, attaching an existing keyword such as FEM to a reference, impossible.)* The editor may add a keyword the library holds anywhere: declared by another source, a variant of a preferred term, or another person's manual keyword. It is recorded as a `manual` line of `vocabulary/assertions.jsonl` for this reference, exactly like a new keyword; the file may then hold several lines of one normal form, and every reader folds them by normal form, so the keyword stays one row and counts this reference as `manual` (a preferred term groups it as before). `library.source.edit` refuses with `duplicate_keyword`, naming the keyword, only when THIS reference already has it (declared by its source or attached before); the whole request is rejected and nothing is written. Removing or retracting a keyword is still not possible from here.

10. **Consequences.** `loadCatalogState` reads one more directory, and its disk signature covers it. A copy of a reference into another library copies the value in force, with the copy's own provenance, not the edit history. The identifiers a person replaced are no longer matched by admission, so re-importing the same file with a typo the person corrected makes a new record; the original value stays in the history and in the raw import. Nothing in an edit contacts the network or a model.

## Alternatives considered

- **Rewrite the records in place.** Rejected: it destroys what the provider or the file said (ADR-0005, ADR-0010) and cannot say who changed what.
- **A project-level overlay file like the typed identifications of `folder-import-actions`.** Rejected for the editor: it lives per library already, travels with a shared library, and the fold reaches every reader instead of only the two places `overlayTypedIdentifications` is called.
- **A synthetic descriptor with provider `person`.** Rejected: the merge of descriptors picks the first provider alphabetically, so the person would not win, and "found in: person" would appear in the provenance.

## Consequences for the UI (phase B)

The reference detail's *Edit metadata* button and the double-click modal open `ReferenceEditor` on `library.source` (values in `metadata`, marks in `metadata.typed`) and save with `library.source.edit`; the editor needs no other method. Fields the server has no value for are drawn *Not read*. The mockup has no history view yet; `library.source.history` waits for one.

## Corrections (2026-12-10)

Found by the audit of this date against the code and the later records. The text above is kept as history.

- "The metadata editor exists only for Documents to review": accepted references are edited in `views/library/ReferenceEditor.tsx`.
- Project paths in the Context are under `.kinquiria/` since ADR-0067; paths inside a library are unchanged.
