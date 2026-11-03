/** The vocabulary protocol schemas. Browser-safe: no Node or harness import (the renderer bundles the protocol). */
import { inProject } from "./keyword-selection-methods.js";
import { array, bool, int, nonEmpty, object, oneOf, type Schema, str } from "./schema.js";

const form: Schema<string> = {
  check(value, path, problems) {
    if (typeof value !== "string" || value.trim() === "" || value.length > 200)
      problems.push(`${path}: expected a normal form of 1 to 200 characters`);
  },
};
const conceptId = nonEmpty();
/** The library whose vocabulary is meant. Absent: the project's destination library (the first writable one on its path). */
const libraryId = nonEmpty();
const historyEntry = object({
  type: oneOf([
    "concept.bound",
    "concept.extended",
    "concept.merged",
    "concept.unbound",
    "concept.renamed",
  ]),
  ts: str(),
  approvedBy: str(),
  detail: str(),
});
const concept = object(
  {
    id: conceptId,
    preferredLabel: str(),
    forms: array(str()),
    createdBy: str(),
    createdTs: str(),
    history: array(historyEntry),
  },
  /** Selected by the project and where the project cites it, directly or through a theme that includes it. Always set by the server. */
  { inProject },
);

export const VOCABULARY_METHODS = {
  /** Every preferred term (concept) of one library's vocabulary, with the history of its bindings (ADR-0038). */
  "vocabulary.concepts.list": {
    params: object({}, { libraryId }),
    result: object({ concepts: array(concept) }, { libraryId }),
  },
  /** A person says these normal forms are one concept: creates it, extends one, or merges several into the one named. The forms must be keywords of the library (`keyword_not_in_library`); a read-only library is `read_only_library`. */
  "vocabulary.concept.bind": {
    params: object(
      {
        forms: {
          check: (value, path, problems) => {
            if (!Array.isArray(value) || value.length < 1 || value.length > 200)
              problems.push(`${path}: expected 1 to 200 forms`);
            else
              value.forEach((item, i) => {
                form.check(item, `${path}[${i}]`, problems);
              });
          },
        } as Schema<readonly string[]>,
      },
      { preferredLabel: nonEmpty(), conceptId, libraryId },
    ),
    result: object({ conceptId, created: bool(), replay: bool() }),
  },
  /** Take one normal form out of its concept; the earlier binding stays in the history. */
  "vocabulary.concept.unbind": {
    params: object({ conceptId, form }, { libraryId }),
    result: object({ concepts: int() }),
  },
  "vocabulary.concept.rename": {
    params: object({ conceptId, preferredLabel: nonEmpty() }, { libraryId }),
    result: object({ concepts: int() }),
  },
} as const;
