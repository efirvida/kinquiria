/** The protocol of open problems (ADR-0017). Browser-safe. */
import { array, bool, int, nonEmpty, object, oneOf, str } from "./schema.js";

const relation = oneOf(["poses", "resolves", "disputes", "addresses", "reaffirms"]);

export const PROBLEMS_METHODS = {
  /**
   * What the works of the project's libraries say is not known, and what later works did about it. There is no status: a
   * page counts the works. `proposed`, on a problem or on one of its works: the agent found it and nobody has kept it.
   * `found`: the words were found on that page. `looking`: the agent is looking for more now. Each change is announced as
   * `ledger.changed`.
   */
  "problems.list": {
    params: object({}),
    result: object({
      problems: array(
        object({
          id: nonEmpty(),
          text: str(),
          scope: str(),
          proposed: bool(),
          /** The themes of the works that state it: a problem has none of its own. */
          themes: array(object({ libraryId: nonEmpty(), id: nonEmpty(), name: str() })),
          /** The problems the person said are this one. Their works are among `works`. */
          merged: array(object({ id: nonEmpty(), text: str(), scope: str() })),
          /** The problems of the list that the agent says are this one, and why; the person decides. */
          same: array(object({ id: nonEmpty(), why: str() })),
          works: array(
            object(
              {
                id: nonEmpty(),
                relation,
                ref: nonEmpty(),
                /** As a sentence cites it ("Okonkwo et al. 2019"), and as a cell names it ("Okonkwo 2019"). */
                name: str(),
                short: str(),
                found: bool(),
                proposed: bool(),
                retracted: bool(),
              },
              {
                page: int(),
                quote: str(),
                /** Of a work that solves or disputes: whether a second reader, which saw only the page, says that its words do. */
                reading: object({
                  outcome: oneOf(["pass", "fail", "inconclusive"]),
                  reason: str(),
                }),
              },
            ),
          ),
        }),
      ),
      looking: bool(),
    }),
  },
  /**
   * The person writes a problem, or changes one with `id`. A new one needs a passage that states it (`poses`), and what it
   * applies to. Each passage is looked for in its PDF: one that is not there is refused (`rejected`) and nothing is written.
   */
  "problems.save": {
    params: object(
      { text: str(), scope: str() },
      { id: nonEmpty(), works: array(object({ note: nonEmpty(), relation })) },
    ),
    result: object({ id: nonEmpty() }),
  },
  /** Keeps what the agent proposed, with the person's name: a problem, or one work (`work`) of a problem that is kept. */
  "problems.keep": {
    params: object({ id: nonEmpty() }, { work: nonEmpty() }),
    result: object({}),
  },
  /** Discards what the agent proposed: a problem, one work of one, or that it is the same as another (`same`). */
  "problems.discard": {
    params: object({ id: nonEmpty() }, { work: nonEmpty(), same: nonEmpty() }),
    result: object({}),
  },
  /**
   * The person says that two problems of one library are the same: `other` leaves the list and its works are read with those
   * of `id`, which keeps its sentence and what it applies to. Nothing is lost: `problems.split` puts `other` back.
   */
  "problems.merge": {
    params: object({ id: nonEmpty(), other: nonEmpty() }),
    result: object({}),
  },
  /** Separates a problem (`id`) that was merged into another: it is in the list again with the works it had. */
  "problems.split": { params: object({ id: nonEmpty() }), result: object({}) },
  /** Takes a problem that was kept off the list. The record says who removed it. */
  "problems.remove": { params: object({ id: nonEmpty() }), result: object({}) },
  /**
   * Starts a task of the agent that reads the works of the project and proposes: problems, about a theme or the whole
   * library; or, with `problem`, what works did about it. `taskId` is its session. Errors: `agent_unavailable`, and
   * `not_found` when no work can be read.
   */
  "problems.look": {
    params: object(
      {},
      { theme: object({ libraryId: nonEmpty(), themeId: nonEmpty() }), problem: nonEmpty() },
    ),
    result: object({ taskId: nonEmpty() }),
  },
} as const;
