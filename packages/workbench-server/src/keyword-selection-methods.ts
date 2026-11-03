/** The project's selection and what the project cites (ADR-0038 decisions 4 and 5). Browser-safe: no Node or harness import (the renderer bundles the protocol). */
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
const kind = oneOf(["keyword", "term", "theme"]);
/** A qualified reference (ADR-0027): a keyword's normal form, a preferred term's `C-nnnn` or a theme's id, in a library of the path. */
const ref = object({ libraryId, kind, id: nonEmpty() });
const items: Schema<readonly Infer<typeof ref>[]> = {
  check(value, path, problems) {
    array(ref).check(value, path, problems);
    if (Array.isArray(value) && (value.length < 1 || value.length > 200))
      problems.push(`${path}: expected 1 to 200 items`);
  },
};

/** Where the project refers to something: `kind` is the sort of place, `label` names it, `path` is relative to the project. */
const place = object({ kind: str(), label: str(), path: str() });
/** Whether the project selected the item, and every place that cites it (directly, or through a term, theme or taxonomy that contains it). Always set by the server. */
export const inProject = object({ selected: bool(), cited: array(place) });
export type InProjectResult = Infer<typeof inProject>;

const selected = object({
  libraryId,
  kind,
  id: nonEmpty(),
  /** A keyword's normal form, a term's preferred label, a theme's label. */
  label: str(),
  addedBy: oneOf(["person", "agent"]),
  ts: str(),
  /** Held through the older project keywords (`keywords.project.add`), with no line in the selection yet. */
  legacy: bool(),
  /** False when the library no longer has this keyword, term or theme. */
  resolved: bool(),
  inProject,
});
const cited = object({ libraryId, kind, id: nonEmpty(), label: str(), cited: array(place) });
const counts = object({ selected: int(), cited: int(), inProject: int() });

export const KEYWORD_SELECTION_METHODS = {
  /**
   * The project's keywords: the items it selected, and the items it only cites (not selected),
   * with the counts behind "In project N". `libraryId` limits both to one library. `legacy.unresolved`
   * are labels added by `keywords.project.add` that no library keyword matches; they stay in the
   * project's older keywords and are not lost.
   */
  "keywords.selection.list": {
    params: object({}, { libraryId }),
    result: object({
      items: array(selected),
      cited: array(cited),
      counts: object({ keywords: counts, terms: counts, themes: counts }),
      legacy: object({ unresolved: array(str()) }),
    }),
  },
  /**
   * Select items of the libraries on the path (a read-only library may be selected from; the selection
   * is the project's). Errors: `not_found` (library not on the path), `unknown_item` (the library has no
   * such keyword, term or theme; nothing is written).
   */
  "keywords.selection.add": {
    params: object({ items }),
    result: object({ added: int(), existing: int() }),
  },
  /**
   * Take items out of the selection. An item that is also cited stays in the project's keywords:
   * `stillInProject` lists those with the places that cite them. `missing` are items that were not selected.
   */
  "keywords.selection.remove": {
    params: object({ items }),
    result: object({ removed: int(), missing: int(), stillInProject: array(cited) }),
  },
} as const;
