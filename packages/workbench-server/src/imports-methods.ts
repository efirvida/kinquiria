/** What comes into the library: files of references, folders and the documents to review: the schemas of the protocol. Browser-safe: no Node import. */
import { empty, libraryId, TASK_STATES } from "./common-schemas.js";
import { inboxFields } from "./library-methods.js";
import { anything, array, bool, int, lit, nonEmpty, object, oneOf, str } from "./schema.js";

const inboxDocument = object(
  {
    id: nonEmpty(),
    state: oneOf(["waiting", "promoted"]),
    format: oneOf(["bibtex", "ris", "csl-json", "pdf"]),
    /** The file in the project the document came from. */
    source: str(),
    libraryId,
    importedAt: nonEmpty(),
    outcome: oneOf(["identified", "from_header", "from_bib", "nothing"]),
    fields: inboxFields,
    /** The field names a person typed (their value differs from what was read). */
    typed: array(nonEmpty()),
    problems: array(str()),
  },
  {
    /** The entry's key in its .bib file; a PDF has none. */
    entryKey: nonEmpty(),
    /** A PDF waits with it, and enters the library with it. */
    hasPdf: lit(true),
    /** What the person made around it in another program: it goes with the document (ADR-0115). */
    comesWith: object({ notes: int(), marks: int(), collections: array(array(nonEmpty())) }),
    identifiedBy: object({ scheme: nonEmpty(), value: nonEmpty() }),
    /**
     * A reference that may be the work of this waiting document: one of the project's libraries has its DOI or ISBN, or
     * a library held the document back for its title, or for its authors and year. Absent once a person said they are
     * two works.
     */
    heldBy: object(
      { scheme: oneOf(["doi", "isbn", "title", "authors"]), qualifiedRef: nonEmpty() },
      /** This document has a PDF, and that reference, which can be changed, has none: `imports.joinMany`. */
      {
        lacksPdf: lit(true),
        /** What the document came with from another program can go to it (`imports.joinMany`). */
        takesNotes: lit(true),
      },
    ),
    /** The references a person said are other works than this waiting document. */
    apart: array(nonEmpty()),
    /** Works found by the title of this waiting document, for the person to say which one it is (`imports.settle`). */
    candidates: array(
      object(
        { title: nonEmpty(), doi: nonEmpty() },
        {
          authors: array(str()),
          year: str(),
          container: str(),
          /** Whether the first author and the year are the ones read from the file; absent when one does not say. */
          sameAuthor: bool(),
          sameYear: bool(),
        },
      ),
    ),
    /** The person's answer about those works. */
    settled: object({ answer: oneOf(["work", "none", "new"]), by: nonEmpty(), ts: nonEmpty() }),
    /** Set when the document is a library reference a person excluded: promoting it into that library restores it. */
    excludedFrom: object(
      {
        libraryId,
        sourceId: nonEmpty(),
        qualifiedRef: nonEmpty(),
        exclusionId: nonEmpty(),
        by: nonEmpty(),
        ts: nonEmpty(),
      },
      { reason: nonEmpty() },
    ),
    promotedTo: object({
      libraryId,
      sourceId: nonEmpty(),
      importId: nonEmpty(),
      by: nonEmpty(),
      ts: nonEmpty(),
    }),
  },
);

/** What came of one document of several: `refused` is why it stayed as it was, as an error of a method says it. */
const outcomeOfOne = object(
  { id: nonEmpty() },
  {
    refused: object({ code: nonEmpty(), message: str() }, { said: anything() }),
  },
);

export const FOLDER_IMPORT_STATUSES = [
  "identified",
  "identified_from_header",
  "ambiguous",
  "unidentified",
  "failed",
  "skipped_known",
] as const;

const importStatus = oneOf(FOLDER_IMPORT_STATUSES);

/** One file of a folder import and what came of it. `documentId`: the document to review the file waits as. */
export const importedFile = object(
  { path: str(), status: importStatus, reason: str() },
  { sourceId: str(), pendingId: str(), documentId: nonEmpty() },
);

export const IMPORTS_METHODS = {
  "import.folder.preview": {
    params: object({ folder: nonEmpty(), libraryId }),
    /** `online`: whether the DOIs the files say can be looked up. */
    result: object({ pdfs: int(), nonPdf: int(), alreadyKnown: int(), online: bool() }),
  },
  "import.folder.start": {
    params: object({ folder: nonEmpty(), libraryId, lookupOnline: bool() }),
    result: object({ taskId: nonEmpty() }),
  },
  /**
   * The files an import has read so far, in the order it reads them (ADR-0036): `from` is how many the caller has. The
   * progress events stay small, since they do not carry the files.
   */
  "import.folder.files": {
    params: object({ taskId: nonEmpty(), from: int() }),
    result: object({ files: array(importedFile) }),
  },
  "import.folder.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  /** The documents to review: one row per document, waiting or promoted. Nothing enters a library here. */
  "imports.list": {
    params: empty,
    result: object({ documents: array(inboxDocument) }),
  },
  /**
   * A person's hand edit of a waiting document's metadata. Only the values that differ are marked typed. A DOI or
   * ISBN that a library source or another waiting document already holds is refused with `duplicate`, and the
   * message names the record it collides with: `DOI <value> already belongs to <library> as <ref>`.
   */
  "imports.update": {
    params: object({ id: nonEmpty(), fields: inboxFields }),
    result: inboxDocument,
  },
  /**
   * A person's answer to `heldBy` (ADR-0005): this document and that reference are two works. A library no longer holds
   * the document back for it, even with the same DOI. Nothing is written to a library.
   */
  "imports.keepApart": {
    params: object({ id: nonEmpty(), qualifiedRef: nonEmpty() }),
    result: inboxDocument,
  },
  /**
   * Look for the works a waiting document may be by the title a person typed. They come back as its `candidates`; none
   * when no title is like it. Refused as `network_not_granted` when the build has no network.
   */
  "imports.findWorks": {
    params: object({ id: nonEmpty(), title: nonEmpty() }),
    result: inboxDocument,
  },
  /**
   * A person's answer about the works found by the title of a waiting document. `work`, with its DOI: the document is that
   * one, and takes its details. `none`: it is none of them. `new`: it is none of them, and it is kept as it is.
   */
  "imports.settle": {
    params: object({ id: nonEmpty(), answer: oneOf(["work", "none", "new"]) }, { doi: nonEmpty() }),
    result: inboxDocument,
  },
  /**
   * Remove one waiting document for good (ADR-0058). The log keeps the fact; the document is no longer listed;
   * its PDF copy is deleted unless another document names the same bytes; the same DOI can be imported again.
   * A document already in a library is refused (`rejected`). A document that is an excluded library reference is
   * deleted from that library too, and is refused with `has_dependants` when claims or evidence rest on it.
   * The person's annotations and notes on its PDF are never deleted: they are listed in `keptNotes`.
   */
  "imports.discard": {
    params: object({ id: nonEmpty() }),
    result: object({
      id: nonEmpty(),
      /** The PDF copy was deleted from disk (false when there was none or another document shares the bytes). */
      bytesDeleted: bool(),
      /** The document was an excluded library reference and is now deleted from that library as well. */
      deletedFromLibrary: bool(),
      keptNotes: array(object({ id: nonEmpty(), notePath: nonEmpty() })),
    }),
  },
  /** The same for several, one after another. What one of them refuses does not stop the others; the change is told once. */
  "imports.discardMany": {
    params: object({ ids: array(nonEmpty()) }),
    result: object({ results: array(outcomeOfOne) }),
  },
  /** Move one waiting document into a library, through the same admission an import uses. */
  "imports.promote": {
    params: object({ id: nonEmpty(), libraryId }),
    result: object({ id: nonEmpty(), libraryId, sourceId: nonEmpty(), importId: nonEmpty() }),
  },
  /**
   * Each of these documents is the reference in its `heldBy`, which has no PDF: the reference takes the one of the
   * document, and nothing else of it changes. As `imports.discardMany` for what is refused.
   */
  "imports.joinMany": {
    params: object({ ids: array(nonEmpty()) }),
    result: object({ results: array(outcomeOfOne) }),
  },
  /** The same for several, as `imports.discardMany`. */
  "imports.promoteMany": {
    params: object({ ids: array(nonEmpty()), libraryId }),
    result: object({ results: array(outcomeOfOne) }),
  },
  /**
   * What the metadata providers hold for one DOI: the answer behind the editor's "fill the other fields".
   * Nothing is written and no document is made. A value that is not a DOI is refused, a DOI no provider
   * knows answers `nothing_found` (a fact about the registries, not an error), and a provider that could not
   * be asked is an error, never an empty answer (ADR-0005).
   */
  "imports.lookupDoi": {
    params: object({ doi: nonEmpty() }),
    result: object(
      {
        status: oneOf(["found", "nothing_found"]),
        /** The DOI as it was looked up: lower case, without a resolver prefix. */
        doi: nonEmpty(),
        /** The providers asked, in the order they were asked. */
        providers: array(oneOf(["crossref", "openalex", "doi"])),
        /** The fields the library model stores, and only the ones the record holds. */
        fields: inboxFields,
        /** A provider that answered with something unusable. It is never read as "nothing found". */
        problems: array(str()),
      },
      {
        /** Which provider answered. Absent when none did. */
        provider: oneOf(["crossref", "openalex", "doi"]),
      },
    ),
  },
} as const;
