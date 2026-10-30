/** The vocabulary protocol schemas. Browser-safe: no Node or harness import (the renderer bundles the protocol). */
import { array, bool, int, nonEmpty, object, oneOf, type Schema, str } from "./schema.js";

const form: Schema<string> = {
  check(value, path, problems) {
    if (typeof value !== "string" || value.trim() === "" || value.length > 200)
      problems.push(`${path}: expected a normal form of 1 to 200 characters`);
  },
};
const conceptId = nonEmpty();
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
const concept = object({
  id: conceptId,
  preferredLabel: str(),
  forms: array(str()),
  createdBy: str(),
  createdTs: str(),
  history: array(historyEntry),
});

export const VOCABULARY_METHODS = {
  /** Every concept of the project's vocabulary, with the history of its bindings. */
  "vocabulary.concepts.list": { params: object({}), result: object({ concepts: array(concept) }) },
  /** A person says these normal forms are one concept: creates it, extends one, or merges several into the one named. */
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
      { preferredLabel: nonEmpty(), conceptId },
    ),
    result: object({ conceptId, created: bool(), replay: bool() }),
  },
  /** Take one normal form out of its concept; the earlier binding stays in the history. */
  "vocabulary.concept.unbind": {
    params: object({ conceptId, form }),
    result: object({ concepts: int() }),
  },
  "vocabulary.concept.rename": {
    params: object({ conceptId, preferredLabel: nonEmpty() }),
    result: object({ concepts: int() }),
  },
} as const;
