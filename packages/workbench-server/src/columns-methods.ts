/** What each column of a table is, and its unit (ADR-0097). Browser-safe. */
import { array, nonEmpty, object, str } from "./schema.js";

const described = object({ name: nonEmpty() }, { what: nonEmpty(), unit: nonEmpty() });

export const COLUMNS_METHODS = {
  /** What was said of the columns of this table, by their names; a column of which nothing was said is not here. */
  "columns.read": {
    params: object({ path: nonEmpty() }),
    result: object({ columns: array(described) }),
  },
  /** Of the columns that are given; what was said of the others stays. Both empty: nothing is said of it any more. */
  "columns.save": {
    params: object({
      path: nonEmpty(),
      columns: array(object({ name: nonEmpty(), what: str(), unit: str() })),
    }),
    result: object({}),
  },
};

export const COLUMNS_EVENTS = { "columns.changed": object({ path: nonEmpty() }) };
