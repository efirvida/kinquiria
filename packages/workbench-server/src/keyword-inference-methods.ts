/** The "infer keywords" and "propose preferred terms" protocol schemas. Browser-safe: no Node or harness import (the renderer bundles the protocol). */
import { array, int, lit, nonEmpty, object, oneOf } from "./schema.js";

const libraryId = nonEmpty();
const proposalState = oneOf(["pending", "accepted", "rejected"] as const);

export const KEYWORD_INFERENCE_METHODS = {
  /**
   * Starts a background agent task that reads the title, abstract, venue and subjects of sources and
   * proposes keywords they do not declare, each citing the field and the words that support it (an
   * abstention is allowed). Nothing is accepted: proposals wait in `keywords.infer.list`.
   * `refs` (at most 25 qualified refs) names the sources; absent, 25 sources of the library that declare
   * no keyword, or of all of them with `all`: those the agent has not read yet, and when it has read
   * them all, the first ones again. `batch` is how many sources the task was given, `remaining` how many
   * more it has not read. `taskId` is the agent session: progress arrives as
   * `agent.state` / `agent.item`, the proposals as `vocabulary.proposals.changed`. Errors:
   * `agent_unavailable` (no model reachable; the message says what to do in Settings), `not_found`
   * (no source to read), `read_only_library`, `invalid_params` (more than 25 refs).
   */
  "keywords.infer.ask": {
    params: object({}, { refs: array(nonEmpty()), all: lit(true), libraryId }),
    result: object({ taskId: nonEmpty(), batch: int(), remaining: int() }),
  },
  /** The inferred-keyword proposals of one library (absent: every library), one row per keyword and source. */
  "keywords.infer.list": {
    params: object({}, { libraryId, state: proposalState }),
    result: object({
      proposals: array(
        object(
          {
            id: nonEmpty(),
            libraryId: nonEmpty(),
            label: nonEmpty(),
            normalForm: nonEmpty(),
            ref: nonEmpty(),
            field: oneOf(["title", "abstract", "venue", "subjects"] as const),
            quote: nonEmpty(),
            model: nonEmpty(),
            ts: nonEmpty(),
            state: proposalState,
          },
          { decidedBy: nonEmpty() },
        ),
      ),
    }),
  },
  /**
   * A person accepts or rejects every pending proposal of one keyword. Accepting writes the keyword,
   * marked inferred, attached to the proposed sources; it then counts as `inferred` in
   * `keywords.provenance`. `read_only_library`, `not_found` (no pending proposal), `rejected` (the keyword is already written).
   */
  "keywords.infer.decide": {
    params: object(
      { normalForm: nonEmpty(), decision: oneOf(["accept", "reject"] as const) },
      { libraryId },
    ),
    result: object({ decided: array(nonEmpty()) }),
  },
  /**
   * A person undoes their last decision on one keyword: its proposals are pending again and a keyword that accepting
   * wrote is withdrawn. `not_found` (nothing decided), `read_only_library`.
   */
  "keywords.infer.reopen": {
    params: object({ normalForm: nonEmpty() }, { libraryId }),
    result: object({ reopened: array(nonEmpty()) }),
  },
  /**
   * Starts a background agent task that groups the library's keywords into preferred terms (which
   * keywords are variants of which), judging each group in two orders. Proposals go to the review
   * queue (`vocabulary.proposals.list`, origin agent, an order-dependent answer labelled `unstable`, an
   * abstention `cannot-tell`); nothing is bound. `keywordCount` is how many keywords it was given
   * (the most used 200 at most). Errors: `agent_unavailable`, `not_found` (fewer than two keywords),
   * `read_only_library`.
   */
  "keywords.groupings.ask": {
    params: object({}, { libraryId }),
    result: object({ taskId: nonEmpty(), keywordCount: int() }),
  },
} as const;
