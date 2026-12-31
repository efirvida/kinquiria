/** A manuscript given to other people and taken back: the schemas of the protocol. Browser-safe: no Node import. */
import { empty } from "./common-schemas.js";
import { bool, int, lit, nonEmpty, object, str } from "./schema.js";

export const SHARING_METHODS = {
  // A manuscript shared as a file (ADR-0086 decisions 8 to 10). `file`: the bytes of a `.kqreview`, in base64.
  /** What a copy would have in it now. */
  "review.prepare": {
    params: object({ path: nonEmpty() }),
    result: object(
      {
        texts: int(),
        bibliographies: int(),
        figures: int(),
        pdf: bool(),
        /** The open ones, of each. */
        comments: int(),
        suggestions: int(),
      },
      /** The text was changed after its PDF was made: the last build failed, or there was none. */
      { pdfOld: lit(true) },
    ),
  },
  /** Makes the copy and gives it back: nothing is written until `review.sent` says it was saved. */
  "review.make": {
    /** `pdf`: the PDF alone, for somebody without the application. */
    params: object({ path: nonEmpty(), comments: bool() }, { ask: str(), pdf: lit(true) }),
    result: object({ id: nonEmpty(), name: nonEmpty(), file: nonEmpty() }),
  },
  "review.sent": { params: object({ id: nonEmpty() }), result: empty },
  /** `copy`: this project is a copy to review, with what the person has written on it so far. */
  "review.received": {
    params: empty,
    result: object(
      {},
      {
        copy: object(
          { from: nonEmpty(), at: str(), main: nonEmpty(), suggestions: int(), comments: int() },
          { ask: nonEmpty() },
        ),
      },
    ),
  },
  /** The person's review of the copy, as the file to give back. */
  "review.give": { params: empty, result: object({ name: nonEmpty(), file: nonEmpty() }) },
  /** A review that came back. `comments`: comments and answers; what was here already is not counted. */
  "review.take": {
    /** `path`: the open manuscript; the notes of a PDF are of it. */
    params: object({ file: nonEmpty(), path: nonEmpty() }),
    result: object(
      { from: nonEmpty(), main: nonEmpty(), comments: int(), suggestions: int() },
      /** Of a PDF: how many of its new notes have a place in the text, and how many have none. */
      { notes: object({ placed: int(), unplaced: int() }) },
    ),
  },
} as const;
