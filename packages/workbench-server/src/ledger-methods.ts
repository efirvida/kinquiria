/** The ledger protocol schemas: the claims of the project's ledgers, read only (ADR-0056 decision 9, ADR-0001). Browser-safe. */
import { array, bool, int, nonEmpty, object, oneOf, record, str } from "./schema.js";

const DIMENSIONS = [
  "locator-validity",
  "semantic-support",
  "execution-reproduction",
  "methodological-assessment",
] as const;
const dimension = oneOf(DIMENSIONS);
const outcome = oneOf(["pass", "fail", "inconclusive", "not_run"]);
const outcomes = object({ pass: int(), fail: int(), inconclusive: int(), not_run: int() });
/** One outcome per check dimension of a claim; there is no overall score (ADR-0001). */
export const claimStates = object({
  "locator-validity": outcome,
  "semantic-support": outcome,
  "execution-reproduction": outcome,
  "methodological-assessment": outcome,
});

const claimRow = {
  id: nonEmpty(),
  text: str(),
  status: oneOf(["promoted", "draft"]),
  revision: int(),
  states: claimStates,
  supporting: int(),
  refuting: int(),
  findings: object({ open: int(), total: int() }),
};
const claimRowOptional = {
  scope: nonEmpty(),
  drafter: nonEmpty(),
  last: object({ dimension, by: nonEmpty(), at: nonEmpty() }),
};

export const LEDGER_METHODS = {
  /**
   * The claims of the ledgers the project's libraries keep (ADR-0016), with the counts the Ledger page draws: promoted
   * claims by id, then drafts. Each claim has one state per check dimension and no overall score (ADR-0001). A claim id
   * that two libraries both hold is the first library's on the path. A library without a ledger holds no claims.
   * At most 500 claims; `truncated` says that more exist.
   */
  "ledger.claims": {
    params: object({}),
    result: object({
      truncated: bool(),
      claims: array(object(claimRow, claimRowOptional)),
      counts: object({
        claims: int(),
        byStatus: object({ promoted: int(), draft: int() }),
        byDimension: object({
          "locator-validity": outcomes,
          "semantic-support": outcomes,
          "execution-reproduction": outcomes,
          "methodological-assessment": outcomes,
        }),
        withOpenFindings: int(),
        openFindings: int(),
        refutedOrInconclusive: int(),
        byKind: record(int()),
      }),
    }),
  },
  /**
   * One claim with its evidence (source, page, quote and the locator's validity result), every check recorded on it and on
   * its evidence (a check of an earlier revision is kept, marked `current: false`) and its findings with their lifecycle.
   * `not_found` for an id no ledger of the project has. Long texts are cut at 2000 characters.
   */
  "ledger.claim": {
    params: object({ id: nonEmpty() }),
    result: object(
      {
        ...claimRow,
        questionIds: array(nonEmpty()),
        evidence: array(
          object(
            {
              id: nonEmpty(),
              relation: str(),
              target: object({ kind: str(), id: str() }, { title: str() }),
              validity: object({ outcome }, { reason: str() }),
            },
            { page: nonEmpty(), quote: str() },
          ),
        ),
        checks: array(
          object(
            {
              id: nonEmpty(),
              dimension,
              subject: object({ kind: str(), id: nonEmpty() }),
              outcome,
              reason: str(),
              limitations: array(str()),
              procedure: nonEmpty(),
              by: nonEmpty(),
              byAgent: bool(),
              exposure: nonEmpty(),
              current: bool(),
            },
            { at: nonEmpty() },
          ),
        ),
        findingList: array(
          object(
            {
              id: nonEmpty(),
              dimension,
              by: nonEmpty(),
              byAgent: bool(),
              reason: str(),
              status: oneOf(["open", "addressed", "confirmed"]),
            },
            { raisedOn: int(), confirmedOn: int() },
          ),
        ),
      },
      { ...claimRowOptional, stagedAt: nonEmpty() },
    ),
  },
} as const;

export const LEDGER_EVENTS = {
  /** A ledger's journal changed: read `ledger.claims` again. */
  "ledger.changed": object({}),
} as const;
