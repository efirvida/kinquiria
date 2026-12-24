/** The ledger protocol schemas: the claims of the project's ledgers, and what a person writes on them (ADR-0056 decision 9, ADR-0001). Browser-safe. */
import { array, bool, int, lit, nonEmpty, object, oneOf, record, str } from "./schema.js";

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
  /** It rests on a source that was marked as retracted. */
  retracted: bool(),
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
      /** Claims whose file was changed, or lost (no `current`), outside the application. They are listed as recorded. */
      damaged: array(
        object({ id: nonEmpty(), recorded: str() }, { current: str(), at: nonEmpty() }),
      ),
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
              /** `ref`: the source as the library names it, to open it in the reader. */
              target: object(
                { kind: str(), id: str() },
                { title: str(), ref: nonEmpty(), retracted: lit(true) },
              ),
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
            /** `revision`: the version of the claim it examined. `byYou`: the person at the keyboard made
             * it. `older`: the passage was looked for with an older rule than today's. */
            { at: nonEmpty(), revision: int(), byYou: lit(true), older: lit(true) },
          ),
        ),
        /** The versions of an admitted claim, oldest first; the first is its acceptance. */
        versions: array(
          object({ revision: int(), by: nonEmpty(), at: nonEmpty() }, { byYou: lit(true) }),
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
            { at: nonEmpty(), raisedOn: int(), confirmedOn: int(), byYou: lit(true) },
          ),
        ),
      },
      { ...claimRowOptional, stagedAt: nonEmpty() },
    ),
  },
  /** What claims rest on: the sources, runs and results named by some claim's evidence, with those claims. */
  "ledger.records": {
    params: object({}),
    result: object({
      sources: array(
        object(
          { ref: nonEmpty(), name: str(), claims: array(nonEmpty()) },
          { retracted: object({ reason: str() }, { byYou: lit(true) }) },
        ),
      ),
      runs: array(
        object({ id: nonEmpty(), name: str(), claims: array(nonEmpty()) }, { repeated: outcome }),
      ),
      results: array(
        object({ id: nonEmpty(), name: str(), claims: array(nonEmpty()) }, { madeBy: str() }),
      ),
    }),
  },
  /** The texts and the maps of the project that name a claim by its id. */
  "ledger.claim.uses": {
    params: object({ id: nonEmpty() }),
    result: object({
      manuscripts: array(object({ path: nonEmpty(), places: int() })),
      maps: array(nonEmpty()),
    }),
  },
  /**
   * The person writes a claim. Without `id`, a new draft in the first library of the project that can be written; a
   * draft is changed in place; an admitted claim gets its next version, whose checks have to be done again. An empty
   * sentence is refused (`rejected`); a read-only library is `read_only_library`, here and in every method below.
   */
  "ledger.claim.save": {
    params: object({ text: str() }, { id: nonEmpty(), scope: str() }),
    result: object({ id: nonEmpty() }),
  },
  /** Accepts a draft with the person's name. Refused (`rejected`) while no passage of it was found, or its source changed. */
  "ledger.claim.accept": { params: object({ id: nonEmpty() }), result: object({}) },
  /** Removes a draft. An admitted claim is `rejected`: it has a history. */
  "ledger.claim.discard": { params: object({ id: nonEmpty() }), result: object({}) },
  /** The check a person made themselves, on the current version of an admitted claim. */
  "ledger.claim.check": {
    params: object(
      {
        id: nonEmpty(),
        dimension,
        outcome: oneOf(["pass", "fail", "inconclusive"]),
        reason: str(),
      },
      { limitation: str() },
    ),
    result: object({}),
  },
  /**
   * Looks for the passages of a claim again in their PDFs, with no model, and records what it finds. `missing`: passages
   * whose PDF is not in the library, which were not looked for.
   */
  "ledger.claim.look": {
    params: object({ id: nonEmpty() }),
    result: object({ looked: int(), missing: int() }),
  },
  /** A claim changed outside the application: `keep` admits the change as a new version, else the recorded text comes back. */
  "ledger.claim.settle": {
    params: object({ id: nonEmpty(), keep: bool() }),
    result: object({}),
  },
  /** Marks a source as retracted, with a reason. The claims that rest on it stay, and say so. It cannot be undone. */
  "ledger.source.retract": {
    params: object({ ref: nonEmpty(), reason: nonEmpty() }),
    result: object({}),
  },
} as const;

export const LEDGER_EVENTS = {
  /** A ledger's journal changed: read `ledger.claims` again. */
  "ledger.changed": object({}),
} as const;
