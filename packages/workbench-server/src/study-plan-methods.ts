/** The protocol of the plan of the study (ADR-0092). Browser-safe. */
import { array, int, lit, nonEmpty, object, str } from "./schema.js";

/** Six answers. An empty one was not said. */
const answers = {
  question: str(),
  measures: str(),
  analysis: str(),
  excludes: str(),
  wrong: str(),
};
const written = object({ ...answers, expects: array(str()) });
const claims = array(object({ id: nonEmpty(), text: str() }));

export const STUDY_PLAN_METHODS = {
  /**
   * The plan of the study: a `draft` until it is fixed for the first time, then its versions, the newest first. A version is
   * never written over. `results`: how many of the person's figures and tables were kept before it was fixed; the one at the
   * top level says how many are kept now. `claims` of an expectation are those that say they answer it; `found`, the
   * claims that say they were found on the way; `unsaid`, the ones that say nothing.
   */
  "plan.read": {
    params: object({}),
    result: object(
      {
        results: int(),
        versions: array(
          object(
            {
              version: int(),
              at: nonEmpty(),
              by: nonEmpty(),
              results: int(),
              ...answers,
              expects: array(object({ id: nonEmpty(), text: str(), claims })),
            },
            { byYou: lit(true), reason: nonEmpty() },
          ),
        ),
        found: claims,
        unsaid: claims,
      },
      { draft: written },
    ),
  },
  /** Keeps the draft as it is being written. `rejected` once the plan was fixed. */
  "plan.save": { params: object({ plan: written }), result: object({}) },
  /**
   * Fixes the plan with the date and the name of the person: the first version, or the next one, which needs a `reason` and
   * a change (`rejected` without). A plan needs its question. An expectation with the same words keeps the date it was
   * fixed first. Announced as `ledger.changed`.
   */
  "plan.fix": {
    params: object({ plan: written }, { reason: str() }),
    result: object({ version: int() }),
  },
} as const;
