/** The keyword provenance protocol schemas. Browser-safe: no Node or harness import (the renderer bundles the protocol). */
import { inProject } from "./keyword-selection-methods.js";
import {
  array,
  bool,
  type Infer,
  int,
  nonEmpty,
  object,
  oneOf,
  type Schema,
  str,
} from "./schema.js";

const libraryId = nonEmpty();
const label: Schema<string> = {
  check(value, path, problems) {
    if (typeof value !== "string" || value.trim().length < 1 || value.trim().length > 120)
      problems.push(`${path}: label must contain 1 to 120 characters after trimming`);
  },
};
const refs: Schema<readonly string[]> = {
  check(value, path, problems) {
    array(nonEmpty()).check(value, path, problems);
    if (Array.isArray(value) && value.length > 500)
      problems.push(`${path}: expected at most 500 refs`);
  },
};

/** Documents that carry a keyword, counted once per origin. A document with two origins counts in both. */
const counts = { extracted: int(), inferred: int(), manual: int() };
const origin = oneOf(["manual", "inferred"]);
const term = object({ id: nonEmpty(), label: str() });

/** What a new keyword collides with. */
export const existingKeyword = object(
  {
    normalForm: str(),
    /** `keyword`: a keyword of that normal form exists; `preferred-term`: only a preferred term holds the name. */
    reason: oneOf(["keyword", "preferred-term"]),
    /** Distinct documents in scope that carry it (for a preferred term: any of its forms). */
    documentCount: int(),
    ...counts,
  },
  { label: str(), preferredTerm: term },
);
export type ExistingKeyword = Infer<typeof existingKeyword>;

const provenanceRow = object(
  {
    normalForm: str(),
    documentCount: int(),
    ...counts,
    /** Each spelling that folds to the normal form, with its own counts. */
    forms: array(object({ label: str(), ...counts })),
    /** Who wrote or accepted it, when; empty for a keyword only sources declare. */
    assertions: array(object({ id: nonEmpty(), origin, by: str(), ts: str(), label: str() })),
  },
  {
    /** The library this keyword belongs to: the same normal form in two libraries is two rows (ADR-0038). Always set by the server. */
    libraryId,
    /** Selected by the project and where the project cites it (ADR-0038 decision 5). Always set by the server. */
    inProject,
    /** The references an accepted suggestion of the agent gave the keyword to; only when asked for (`inferredRefs`). */
    inferredRefs: array(str()),
  },
);

export const KEYWORD_PROVENANCE_METHODS = {
  /** Every keyword normal form in scope with the documents counted per origin; written keywords with no documents are rows with zero counts. */
  "keywords.provenance": {
    params: object({}, { libraryId, inferredRefs: bool() }),
    result: object({ keywords: array(provenanceRow) }),
  },
  /**
   * The references that carry a keyword (or every normal form of a preferred term), each once: `declared` when the source
   * prints it, else `manual` when a person wrote or attached it. With `inferred`, also the ones where only the agent
   * suggested it and a person accepted it. Read-only.
   */
  "keywords.documents": {
    params: object({ normalForms: array(nonEmpty()) }, { libraryId, inferred: bool() }),
    result: object({
      documents: array(
        object({
          qualifiedRef: nonEmpty(),
          title: str(),
          origin: oneOf(["declared", "manual", "inferred"]),
        }),
      ),
    }),
  },
  /** Read-only: is this label free, or what holds the name? Safe to call on every keystroke. */
  "keywords.manual.check": {
    params: object({ label }, { libraryId }),
    result: object({ normalForm: str(), available: bool() }, { existing: existingKeyword }),
  },
  /** A person writes a keyword, optionally attached to sources (`<library>:<source>`). A taken name is `duplicate_keyword`. */
  "keywords.manual.create": {
    params: object({ label }, { refs, libraryId }),
    result: object({
      keyword: object({
        id: nonEmpty(),
        normalForm: str(),
        label: str(),
        refs: array(str()),
        by: str(),
        ts: str(),
      }),
    }),
  },
} as const;
