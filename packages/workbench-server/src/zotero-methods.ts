/** Reading a Zotero library that is in use, through the interface Zotero offers on this computer (ADR-0005, amendment of 2026-12-26). Browser-safe. */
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
    }),
    result: object({
      /** The references read, and how many of them were waiting already. */
      documents: int(),
      alreadyInInbox: int(),
      pdfs: int(),
      /** The titles of those whose PDF could not be copied. */
      withoutPdf: array(str()),
    }),
  },
} as const;
