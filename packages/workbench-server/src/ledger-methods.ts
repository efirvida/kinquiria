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
  /** Some of its evidence is numbers read from a drawing: a fact about the evidence, not a check (ADR-0084). */
  estimated: lit(true),
  last: object({ dimension, by: nonEmpty(), at: nonEmpty() }),
};
/** Whether the plan of the study foresaw it, as the person said (ADR-0092). */
const planned = oneOf(["planned", "found"]);

const commentStatus = oneOf(["open", "answered", "closed"]);
/**
 * What is taken as evidence, one of three, and how it bears on the claim: `note`, a passage by the note or the highlight it
 * is marked with; `result`, a figure or a table the person kept, by its reference (ADR-0084); `proof`, a theorem of a Lean
 * file that is proved (ADR-0085).
 */
const evidenceFrom = object(
  { relation: oneOf(["supports", "refutes", "mentions"]) },
  { note: nonEmpty(), result: nonEmpty(), proof: object({ path: nonEmpty(), name: nonEmpty() }) },
);

/**
 * How a theorem stands now, against what it was when the claim took it. `other`: it is proved, and it states something else.
 * `gap`: in it, or in what it uses (`through`). `refused`: Lean does not accept its file. `lost`: it is not there.
 */
export const PROOF_STANDINGS = [
  "proved",
  "gap",
  "assumes",
  "changed",
  "other",
  "refused",
  "lost",
] as const;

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
      claims: array(object(claimRow, { ...claimRowOptional, plan: planned })),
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
   * The accepted claims whose basis changed after a person last checked them: a source was `retracted`, the same cell or
   * chart gave something `newer`, the `data` a result was made with changed and it was kept, a passage or a file was `lost`, or its
   * theorem is not proved any more, or states something else (`proof`). A check of the person takes it out.
   */
  "ledger.waiting": {
    params: object({}),
    result: object({
      claims: array(
        object({
          id: nonEmpty(),
          why: array(oneOf(["retracted", "newer", "data", "lost", "proof"])),
          since: nonEmpty(),
        }),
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
              /**
               * `ref`: the source as the library names it, to open it in the reader. Of a result of the person: the kept
               * file, what made it, the notebook it came out of, whether it is an estimate, `newerFile` and `newer`, what the same
               * cell or chart gave since.
               */
              target: object(
                { kind: str(), id: str() },
                {
                  title: str(),
                  ref: nonEmpty(),
                  retracted: lit(true),
                  file: nonEmpty(),
                  from: nonEmpty(),
                  notebook: nonEmpty(),
                  estimate: lit(true),
                  newer: str(),
                  newerFile: str(),
                  /** The data it was made with that changed since (ADR-0094). */
                  oldData: array(nonEmpty()),
                  /** Of a theorem: what it states and the definitions of its file it is written with, as the claim took them. */
                  proof: object(
                    { state: oneOf(PROOF_STANDINGS), states: str(), terms: array(str()) },
                    { lean: nonEmpty(), through: array(nonEmpty()) },
                  ),
                },
              ),
              validity: object({ outcome }, { reason: str() }),
            },
            {
              page: nonEmpty(),
              quote: str(),
              /** What a person found when they read a theorem beside this claim, as both are now. */
              compared: object(
                { outcome: oneOf(["pass", "fail"]), reason: str(), by: nonEmpty() },
                { at: nonEmpty(), byYou: lit(true) },
              ),
            },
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
        /** What people said about it, oldest first (ADR-0056, amendment 2026-12-24). */
        comments: array(
          object(
            { id: nonEmpty(), by: nonEmpty(), at: nonEmpty(), text: str(), status: commentStatus },
            { byYou: lit(true) },
          ),
        ),
        /** Where people looked for what is against it, oldest first. It is no check, and nothing in the record rests on it. */
        searches: array(
          object(
            { id: nonEmpty(), by: nonEmpty(), at: nonEmpty(), where: str() },
            { byYou: lit(true) },
          ),
        ),
      },
      /**
       * `falseIf`: what would show that it is false, in the words of the person. `plan`: what they said of the plan of the
       * study; of a planned one, the expectation it answers and when that was fixed first. `late`: a result it rests on was
       * kept before that.
       */
      {
        ...claimRowOptional,
        stagedAt: nonEmpty(),
        falseIf: nonEmpty(),
        plan: object(
          { is: planned },
          { expectation: nonEmpty(), expects: str(), since: nonEmpty(), late: lit(true) },
        ),
      },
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
  /**
   * What a person can take as evidence: the notes and highlights of the project that are on a passage of a reference its
   * libraries have. `note` is what `ledger.claim.save` and `ledger.claim.evidence` take. `quote`: the words of the passage,
   * absent for an area of the page; `text`: what the person wrote, absent for a highlight. In the order of the reference
   * and the page. Long texts are cut at 2000 characters.
   */
  "ledger.passages": {
    params: object({}),
    result: object({
      passages: array(
        object(
          { note: nonEmpty(), path: nonEmpty(), ref: nonEmpty(), source: nonEmpty(), page: int() },
          { quote: str(), text: str() },
        ),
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
   *
   * `evidence` is added as `ledger.claim.evidence` adds it, all of it or none; a new draft goes to the library that has
   * its references. `without`: evidence, by id, that is taken out of a draft. `plan`: the expectation of the plan of the study
   * that it answers, `found` when it was found on the way, or empty; it makes no new version.
   */
  "ledger.claim.save": {
    params: object(
      { text: str() },
      {
        id: nonEmpty(),
        scope: str(),
        falseIf: str(),
        evidence: array(evidenceFrom),
        without: array(nonEmpty()),
        plan: str(),
      },
    ),
    result: object({ id: nonEmpty() }),
  },
  /**
   * Adds a passage or a result to a claim. A passage is looked for in its PDF, and the file of a result is compared with
   * what was kept, with no model: a draft keeps it whatever that found; an accepted claim takes it only when it was found,
   * else `rejected` with what was found instead. A result enters the ledger of the claim here, and not before.
   */
  "ledger.claim.evidence": {
    params: object({ id: nonEmpty(), evidence: evidenceFrom }),
    result: object({}),
  },
  /** The person read a theorem beside the claim: whether it states the same and, when it does not, what is different (ADR-0085). */
  "ledger.claim.compare": {
    params: object({ id: nonEmpty(), evidence: nonEmpty(), same: bool() }, { different: str() }),
    result: object({}),
  },
  /** The person says something about a claim. It is no check, and nothing in the record rests on it. */
  "ledger.claim.comment": {
    params: object({ id: nonEmpty(), text: str() }),
    result: object({}),
  },
  /** The person says that they looked for what is against the claim, and where. */
  "ledger.claim.searched": {
    params: object({ id: nonEmpty(), where: str() }),
    result: object({}),
  },
  /** Where a comment stands: `answered`, then `closed`; either is opened again with `open`. */
  "ledger.claim.comment.mark": {
    params: object({ id: nonEmpty(), comment: nonEmpty(), status: commentStatus }),
    result: object({}),
  },
  /** Accepts a draft with the person's name. Refused (`rejected`) while a passage of it was not found, or its source changed. */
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
