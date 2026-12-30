/** Reading the library that a person has in Zotero, in use, or in EndNote (ADR-0005, notes of 2026-12-26 and 2026-12-29). Browser-safe. */
import { array, bool, int, lit, nonEmpty, object, oneOf, str, tagged } from "./schema.js";

const place = object(
  {
    /** The library of the person, a group, or a collection of one of them, as Zotero addresses it. */
    id: nonEmpty(),
    /** Its name in Zotero; empty for the person's own library. */
    name: str(),
    /** How deep it is: 0 for a library, 1 for its collections. */
    depth: int(),
    references: int(),
  },
  {
    /** The last time it was read into this project, and how many references are new or changed since. */
    read: object({ at: nonEmpty(), changed: int() }),
  },
);

/** What an import of another program brought to Documents to review. */
const brought = object(
  {
    /** The references read, and how many of them were waiting already. */
    documents: int(),
    alreadyInInbox: int(),
    pdfs: int(),
    /** The titles of those whose PDF could not be copied. */
    withoutPdf: array(str()),
    /** The notes and marks of the person that were not here: they go with their references. */
    notes: int(),
  },
  {
    /** How many were not read, because the person stopped it. */
    left: int(),
  },
);

export const ZOTERO_METHODS = {
  /** What Zotero has now. `closed`: nothing answers; `forbidden`: Zotero is open and does not let other programs read it. */
  "library.zotero.places": {
    params: object({}),
    result: tagged("state", {
      ready: object({ state: lit("ready"), places: array(place) }),
      closed: object({ state: lit("closed") }),
      forbidden: object({ state: lit("forbidden") }),
    }),
  },
  /**
   * Reads the references of a place into Documents to review, never into a library. `what`: all of them, or those that are new
   * or changed since the place was last read. `pdfs`: with a copy of the PDF of each. Nothing is written in Zotero.
   */
  "library.zotero.read": {
    params: object({
      libraryId: nonEmpty(),
      place: nonEmpty(),
      what: oneOf(["all", "changed"]),
      pdfs: bool(),
      /** The notes of the person and their marks on the PDFs; the collections, each as a theme of the library. */
      notes: bool(),
      collections: bool(),
    }),
    result: brought,
  },
  /** What a library of EndNote has: a file `.enl` or `.enlx`, or the XML that EndNote exports. The file is only read. */
  "library.endnote.look": {
    params: object({ path: nonEmpty() }),
    result: object({
      name: str(),
      references: int(),
      /** How many references have a PDF that can be copied, and how many have one that is not beside the file. */
      pdfs: int(),
      pdfsAway: int(),
      /** How many references have notes of the person. */
      notes: int(),
    }),
  },
  /** Reads all its references into Documents to review, never into a library. Nothing is written in EndNote. */
  "library.endnote.read": {
    params: object({ path: nonEmpty(), libraryId: nonEmpty(), pdfs: bool(), notes: bool() }),
    result: brought,
  },
  /** Stops the reading of Zotero or of EndNote that goes on: it answers with what it brought until then. */
  "library.bringing.stop": { params: object({}), result: object({}) },
} as const;

export const ZOTERO_EVENTS = {
  /** How many references of another program have been read, and how many there are. */
  "library.bringing": object({ done: int(), total: int() }),
} as const;
