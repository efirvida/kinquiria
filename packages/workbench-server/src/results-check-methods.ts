/** The analyses run from the beginning and what comes out, beside what was kept. Browser-safe: no Node import. */
import { empty } from "./common-schemas.js";
import {
  anything,
  array,
  bool,
  type Infer,
  int,
  lit,
  nonEmpty,
  num,
  object,
  oneOf,
  record,
  str,
} from "./schema.js";

/** `absent`: it did not come out again. */
export const CHECK_OUTCOMES = ["same", "different", "absent"] as const;

const result = object(
  {
    /** The reference that names it, its title, and its file. */
    id: nonEmpty(),
    title: nonEmpty(),
    path: nonEmpty(),
    type: oneOf(["figure", "table"] as const),
    keptAt: nonEmpty(),
  },
  {
    /** Nothing while its analysis has not ended. */
    outcome: oneOf(CHECK_OUTCOMES),
    /** Of two tables that can be laid one over the other: their values, how many differ, and by how much at most (0.02 is 2 %). */
    values: int(),
    changed: int(),
    most: num(),
    /** It was kept with other versions of the packages. */
    otherVersions: lit(true),
    /** The data it was made with that changed since (ADR-0094). */
    oldData: array(nonEmpty()),
  },
);

const analysis = object(
  {
    path: nonEmpty(),
    /** `missing`: the project no longer has it. `skipped`: the check was stopped before. */
    state: oneOf(["waiting", "running", "ok", "failed", "missing", "skipped"] as const),
    results: array(result),
  },
  {
    seconds: num(),
    /** The error that ended it, and the cell it was in, from 1. */
    error: str(),
    cell: int(),
  },
);

const check = object(
  {
    at: nonEmpty(),
    /** `closed`: the application was closed under it. */
    state: oneOf(["running", "done", "stopped", "closed", "failed"] as const),
    analyses: array(analysis),
  },
  {
    seconds: num(),
    environment: nonEmpty(),
    lockfile: nonEmpty(),
    problem: str(),
    /** The sentence of `problem` and what goes in it, for the page to say it in the person's language. */
    said: object({ text: nonEmpty() }, { values: record(anything()) }),
  },
);
export type ResultsCheck = Infer<typeof check>;
export type CheckedAnalysis = ResultsCheck["analyses"][number];
export type CheckedResult = CheckedAnalysis["results"][number];

export const RESULTS_CHECK_METHODS = {
  /**
   * What a check would run now, and the last one. `left`: kept results that are not compared, because a newer one took their
   * place (`older`) or no analysis of the project made them (`others`).
   */
  "results.check.read": {
    params: object({}),
    result: object(
      {
        analyses: array(analysis),
        left: object({ older: int(), others: int() }),
      },
      {
        last: check,
        /** Why nothing can run now. */
        reason: str(),
      },
    ),
  },
  /**
   * Runs from the beginning every analysis that made a kept result, and those that write what they read, in a copy of the
   * project: no file, notebook or console of the person changes. It answers when it began.
   */
  "results.check.start": {
    params: object({}),
    result: object({ started: bool() }, { reason: str() }),
  },
  "results.check.stop": { params: object({}), result: empty },
  /** What came out in place of a kept figure or table, when it was another: a picture, or the table with what each value was. */
  "results.check.other": {
    params: object({ path: nonEmpty() }),
    result: object(
      {},
      {
        picture: object({ mime: nonEmpty(), base64: nonEmpty() }),
        table: object({
          header: array(str()),
          numbers: array(bool()),
          rows: array(
            object(
              { cells: array(object({ text: str() }, { was: str() })) },
              { only: oneOf(["newer", "older"] as const) },
            ),
          ),
          total: int(),
        }),
        /** The two tables have not the same columns or rows: `table` is the one that came out. */
        apart: lit(true),
      },
    ),
  },
} as const;

export const RESULTS_CHECK_EVENTS = {
  /** A check began, went on or ended. */
  "results.check.changed": object({}),
} as const;
