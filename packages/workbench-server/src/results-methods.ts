/** The kept figures and tables as they are drawn where something names them. Browser-safe: no Node import. */
import { array, bool, int, lit, nonEmpty, object, oneOf, str } from "./schema.js";

/** What names a file of the project, or rests on it. `path`: the file it is in, when it is one. */
const uses = object(
  {
    uses: array(
      object(
        {
          /** `kept_figure`, `kept_table`: a result that was kept from an analysis that read the file. */
          kind: oneOf([
            "claim",
            "note",
            "manuscript",
            "map",
            "figure",
            "notebook",
            "file",
            "kept_figure",
            "kept_table",
          ] as const),
          name: nonEmpty(),
        },
        { path: nonEmpty() },
      ),
    ),
  },
  { incomplete: lit(true) },
);
const kept = object({ id: nonEmpty(), title: nonEmpty(), path: nonEmpty(), keptAt: str() });

export const RESULTS_METHODS = {
  /**
   * What names a kept figure or table, by its file: claims and drafts, notes, and files of the project. `incomplete`: the
   * project has more files than are looked at, or one too large to read.
   */
  "results.uses": {
    params: object({ path: nonEmpty() }),
    result: uses,
  },
  /**
   * The same of any file of the project: what names it by its place, seen from where it says so, the results that were kept
   * from an analysis that read it, and the claims that rest on those.
   */
  "files.uses": {
    params: object({ path: nonEmpty() }),
    result: uses,
  },
  /** Deletes a kept figure or table, and its record, at the revision the person saw; refused while something names it. */
  "results.delete": {
    params: object({ path: nonEmpty(), revision: nonEmpty() }, { forGood: lit(true) }),
    result: object({}),
  },
  /**
   * A kept figure or table to be drawn in the answer that names it (ADR-0091 decision 5). With `newer`, both are tables and
   * the rows are those of the newer one, each value with what the older one had. A long table is given in part: at most 200
   * rows, those with a change when two are compared.
   */
  "results.card": {
    params: object({ id: nonEmpty() }, { newer: nonEmpty() }),
    result: object(
      { type: oneOf(["figure", "table"] as const), result: kept },
      {
        newer: kept,
        table: object(
          {
            header: array(str()),
            /** Which columns hold numbers. */
            numbers: array(bool()),
            rows: array(
              object(
                { cells: array(object({ text: str() }, { was: str() })) },
                { only: oneOf(["newer", "older"] as const) },
              ),
            ),
            total: int(),
          },
          { compared: object({ values: int(), changed: int() }) },
        ),
        /** Two tables that cannot be compared: the columns or the rows are not the same. `table` is the newer one. */
        apart: lit(true),
        /** The file is not what was kept, or cannot be read as a table. */
        problem: oneOf(["missing", "changed", "too_large", "unsupported"] as const),
      },
    ),
  },
} as const;
