/** A person's decisions about the files of a folder import (#209). Browser-safe: no Node or harness import (the renderer bundles the protocol). */
import { array, bool, lit, nonEmpty, object, oneOf, str } from "./schema.js";

const libraryId = nonEmpty();

/**
 * A value a person typed over a source's imported metadata. Resolving it needs a network: M10. `fields` are
 * the ones a person typed: a title or DOI typed for an unidentified file, or any field edited on an accepted
 * reference (ADR-0057); `keywords` are the ones a person added.
 */
export const typedByPerson = object({
  by: lit("person"),
  actor: nonEmpty(),
  ts: str(),
  actionId: nonEmpty(),
  fields: array(
    oneOf([
      "title",
      "authors",
      "year",
      "container",
      "doi",
      "isbn",
      "issn",
      "url",
      "abstract",
      "keywords",
      "volume",
      "pages",
      "publisher",
      "entryType",
    ]),
  ),
  resolved: lit(false),
});

const candidate = object(
  { sourceId: nonEmpty(), title: str(), authors: array(str()) },
  { doi: str(), year: str() },
);
const decision = object(
  {
    id: nonEmpty(),
    kind: oneOf(["pick-candidate", "keep-as-new", "typed-identification"]),
    path: str(),
    actor: nonEmpty(),
    ts: str(),
    decidedBy: lit("person"),
  },
  { sourceId: nonEmpty() },
);
/** What a decision about a file did: refused (`accepted: false`, the reasons in `problems`) or recorded. */
const outcome = object(
  { accepted: bool(), problems: array(str()) },
  { actionId: nonEmpty(), sourceId: nonEmpty() },
);
const ambiguous = {
  libraryId,
  /** The folder the import read, as given to `import.folder.start`. */
  folder: nonEmpty(),
  /** The file's path inside that folder, as in the task result. */
  path: nonEmpty(),
  /** The `pendingId` of the file in the task result. */
  pendingId: nonEmpty(),
};

export const FOLDER_IMPORT_METHODS = {
  "import.folder.candidates": {
    params: object({ libraryId, pendingId: nonEmpty() }),
    result: object(
      {
        pendingId: nonEmpty(),
        importId: nonEmpty(),
        reason: str(),
        candidates: array(candidate),
      },
      { detail: str(), decision },
    ),
  },
  "import.folder.pick": {
    params: object({ ...ambiguous, sourceId: nonEmpty() }),
    result: outcome,
  },
  "import.folder.keepAsNew": { params: object(ambiguous), result: outcome },
  /** A typed DOI and/or title for a file kept as file only. A malformed DOI is refused (`accepted: false`). */
  "import.folder.identify": {
    params: object(
      { libraryId, path: nonEmpty(), sourceId: nonEmpty() },
      { doi: str(), title: str() },
    ),
    result: outcome,
  },
} as const;
