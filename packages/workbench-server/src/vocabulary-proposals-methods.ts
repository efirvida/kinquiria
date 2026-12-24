/** The vocabulary proposal protocol schemas. Browser-safe: no Node or harness import (the renderer bundles the protocol). */
import { array, bool, int, nonEmpty, object, oneOf, str } from "./schema.js";

const proposalId = nonEmpty();
/** The library whose vocabulary is meant. Absent: the project's destination library (the first writable one on its path). */
const libraryId = nonEmpty();
const states = ["pending", "accepted", "rejected", "split", "withdrawn"] as const;
const example = object({ ref: nonEmpty(), title: str() }, { year: int() });
/** A form of the proposal and the concept it already belongs to, when it does. */
const rule = object(
  { form: nonEmpty(), label: str() },
  { conceptId: nonEmpty(), conceptLabel: str() },
);
const outcome = oneOf(["same_concept", "related_not_same", "different", "cannot_tell"]);
/** What a decision model answered and saw; one probe per order in which the labels were shown. */
const decision = object({
  outcome,
  packet: str(),
  probes: array(object({ shownFirst: str(), outcome })),
});
const proposal = object(
  {
    id: proposalId,
    kind: oneOf(["same-concept"]),
    forms: array(nonEmpty()),
    /** The printed label of each form, same order as `forms`. */
    labels: array(str()),
    sourceCounts: array(int()),
    preferredLabel: str(),
    origin: oneOf([
      "normal-form-variant",
      "acronym",
      "similarity",
      "agent",
      "note-tag",
      "vocabulary",
    ]),
    evidence: str(),
    proposedBy: str(),
    ts: str(),
    state: oneOf(states),
    examples: array(example),
    rules: array(rule),
  },
  {
    procedure: str(),
    model: str(),
    inBoth: int(),
    verdict: oneOf(["unstable", "cannot-tell"]),
    decision,
    /** What an agent read when its proposal has no decision: titles only, with abstract. */
    packet: str(),
    /** The controlled vocabulary that says so; `adds`: the form that accepting writes as a new keyword. */
    vocabulary: object({ name: nonEmpty() }, { code: nonEmpty(), adds: nonEmpty() }),
    decidedBy: str(),
    decidedTs: str(),
    reason: str(),
    conceptId: nonEmpty(),
    /** Present when accepting would be refused: the forms already belong to more than one concept. */
    blocked: object({ form: nonEmpty(), conceptId: nonEmpty(), conceptLabel: str() }),
  },
);

export const VOCABULARY_PROPOSALS_METHODS = {
  /** The project's proposals to bind keyword forms into one concept; every state, or one. */
  "vocabulary.proposals.list": {
    params: object({}, { state: oneOf(states), libraryId }),
    result: object(
      {
        proposals: array(proposal),
        counts: object({ pending: int(), unstable: int(), cannotTell: int(), blocked: int() }),
      },
      { libraryId },
    ),
  },
  /** Look for forms that may be one concept in the keyword groups of the project path. Deterministic: no model, no network. */
  "vocabulary.proposals.generate": {
    params: object({}, { libraryId }),
    result: object({ groups: int(), proposed: int(), known: int(), withdrawn: int() }),
  },
  /**
   * Match a controlled vocabulary the person chose (SKOS, or a table) with the library's keywords. What it finds waits as
   * proposals; nothing is bound and nothing of the file is kept but the names it gave.
   */
  "vocabulary.importFile": {
    params: object({ path: nonEmpty() }, { libraryId }),
    result: object({
      vocabulary: nonEmpty(),
      subjects: int(),
      proposed: int(),
      /** Matches that were already suggested, or are already one term. */
      known: int(),
    }),
  },
  /** A person approves: the forms are bound as a concept and the decision is recorded. */
  "vocabulary.proposal.accept": {
    params: object({ proposalId }, { preferredLabel: nonEmpty(), libraryId }),
    result: object({ conceptId: nonEmpty(), created: bool() }),
  },
  /** A person says no; the proposal stays in history as rejected and is not proposed again. */
  "vocabulary.proposal.reject": {
    params: object({ proposalId }, { reason: str(), libraryId }),
    result: object({ pending: int() }),
  },
  /** A person keeps the labels apart and records why. */
  "vocabulary.proposal.split": {
    params: object({ proposalId }, { reason: str(), libraryId }),
    result: object({ pending: int() }),
  },
  /** A person undoes their decision: the proposal is pending again, and the forms accepting bound leave the concept. */
  "vocabulary.proposal.reopen": {
    params: object({ proposalId }, { libraryId }),
    result: object({ pending: int() }),
  },
} as const;
