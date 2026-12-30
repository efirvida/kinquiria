/**
 * The protocol of the check before submitting (ADR-0023). A check is a list of things to look at, by section, with the
 * passages and the arithmetic of each. There is no score, no pass and no fail in it. Browser-safe.
 */
import { array, bool, int, lit, nonEmpty, num, object, oneOf, record, str } from "./schema.js";

const path = nonEmpty();
/** A day: `2026-12-03`. */
const day = nonEmpty();

/** What a person said of the rules or the list: where they are from and when they were taken. */
const sourced = { name: nonEmpty(), source: nonEmpty(), takenOn: day };
const rulesFields = {
  ...sourced,
  /** The sections it asks for, each with the most words it may have when the rules say so. */
  sections: array(object({ name: nonEmpty() }, { words: int() })),
  statements: array(nonEmpty()),
  formats: array(nonEmpty()),
};
/** The sizes it asks of a figure: columns in mm, resolution in dots per inch, letters in points. */
const figureSizes = object(
  {},
  { one: num(), oneHalf: num(), two: num(), dpi: num(), smallest: num(), largest: num() },
);
const rulesOptional = {
  version: nonEmpty(),
  abstractWords: int(),
  textWords: int(),
  figures: int(),
  tables: int(),
  figureSizes,
  style: nonEmpty(),
};
const listFields = { ...sourced, items: array(nonEmpty()) };
/** `doesNotCover`: what the list leaves out, in the person's words. */
const listOptional = { version: nonEmpty(), doesNotCover: nonEmpty() };

const kept = { id: nonEmpty(), addedAt: nonEmpty() };
const rules = object({ ...rulesFields, ...kept }, rulesOptional);
const list = object({ ...listFields, ...kept }, listOptional);

export const SUBMISSION_SECTIONS = [
  "rules",
  "list",
  "numbers",
  "references",
  "claims",
  "review",
] as const;
export type SubmissionSection = (typeof SUBMISSION_SECTIONS)[number];

/** Every thing a check can say. The screen has the words for each, with the `values` in them. */
export const SUBMISSION_KINDS = [
  // Rules of the journal.
  "words_over",
  "words_within",
  "words_unread",
  "count_over",
  "count_within",
  "section_absent",
  "section_there",
  "statement_absent",
  "statement_there",
  "style_other",
  "style_same",
  "style_unread",
  "format_other",
  "format_same",
  "format_unread",
  // Checklist.
  "item_present",
  "item_partial",
  "item_missing",
  "item_na",
  "item_unlooked",
  "item_suggested",
  "item_lost",
  // Numbers.
  "test_differs",
  "tests_agree",
  "mean_impossible",
  "percent_differs",
  "percents_agree",
  "parts_differ",
  "sizes_differ",
  "value_lost",
  "value_newer",
  "result_newer",
  "value_old_data",
  "result_old_data",
  "values_same",
  "typed_same",
  "typed_unlinked",
  "unit_differs",
  "units_same",
  "table_image",
  "tables_kept",
  "figures_unread",
  // References.
  "key_unknown",
  "retracted",
  "noticed",
  "retractions_none",
  "retractions_unasked",
  "source_not_found",
  "bib_differs",
  "bib_agrees",
  "bib_made",
  "bib_absent",
  "copies_found",
  "copies_none",
  "copies_unread",
  // Claims.
  "claim_unsupported",
  "claim_mentioned",
  "claim_against",
  "claim_one_source",
  "claim_unchecked",
  "claim_unreviewed",
  "claims_supported",
  "equations_proved",
  "statements_proved",
  "equation_differs",
  "claims_none",
  "sentence_unlinked",
  // Reviewers.
  "review_concern",
  "review_split",
  "review_settled",
] as const;
export type SubmissionKind = (typeof SUBMISSION_KINDS)[number];

const passage = object(
  { quote: str() },
  {
    /** Where it is in the project. */
    path,
    line: int(),
    /** Where it is when it is not in the project: "Nakamura 2020, page 9". */
    from: nonEmpty(),
  },
);
const finding = object(
  {
    id: nonEmpty(),
    kind: oneOf(SUBMISSION_KINDS),
    state: oneOf(["look", "there", "unchecked", "na", "split"] as const),
    values: record(str()),
    passages: array(passage),
  },
  {
    /** The arithmetic, as a person would write it. */
    sum: str(),
    /** The person set it aside, for this reason. */
    aside: object({ reason: str(), by: nonEmpty(), at: nonEmpty() }),
  },
);

const check = object(
  {
    id: nonEmpty(),
    at: nonEmpty(),
    sections: array(object({ id: oneOf(SUBMISSION_SECTIONS), findings: array(finding) })),
    /** The files it read. */
    files: array(path),
    /** The text is not the one it read. */
    changed: bool(),
  },
  { rules, list, /** The review it took the concerns from. */ review: nonEmpty() },
);

const statement = object(
  { text: str() },
  {
    /** Who said that they reviewed the text and answer for it. */
    confirmed: object({ by: nonEmpty(), at: nonEmpty() }),
    /** The person wrote in it: it is not made again from the records. */
    edited: lit(true),
  },
);

const view = object(
  {
    /** The manuscript: the main file of the one that was given. */
    path,
    rules: array(rules),
    lists: array(list),
    /** The checks made, the newest first. */
    checks: array(object({ id: nonEmpty(), at: nonEmpty() })),
    statement,
  },
  {
    /** The rules and the list the person chose for this manuscript. */
    chosenRules: nonEmpty(),
    chosenList: nonEmpty(),
    check,
  },
);

const onItem = { path, list: nonEmpty(), item: int() };

const asked = { sessionId: nonEmpty(), path, text: nonEmpty() };

export const SUBMISSION_METHODS = {
  /** The check of a manuscript, the last or the one named, with what can be checked against. */
  "submission.get": { params: object({ path }, { check: nonEmpty() }), result: view },
  /** Checks the manuscript now. `rules` and `list`: which to check against; an empty one is none, a missing one the last. */
  "submission.check": {
    params: object({ path }, { rules: str(), list: str() }),
    result: view,
  },
  /** Keeps the rules of a journal. Rules are never changed: another version is another set, and the checks keep theirs. */
  "submission.rules.save": {
    params: object(rulesFields, rulesOptional),
    result: object({ id: nonEmpty() }),
  },
  "submission.list.save": {
    params: object(listFields, listOptional),
    result: object({ id: nonEmpty() }),
  },
  /** Sets a finding aside, with the reason; no `reason` brings it back. */
  "submission.aside": {
    params: object({ path, finding: nonEmpty() }, { reason: nonEmpty() }),
    result: view,
  },
  /**
   * What the person says of an item of the checklist: the passage that answers it, all of it or a part, that it does not
   * apply, that nothing answers it, or nothing yet. `present` and `partial` need a passage: `quote`, or the one suggested.
   */
  "submission.item": {
    params: object(
      { ...onItem, state: oneOf(["present", "partial", "missing", "na", "none"] as const) },
      { quote: nonEmpty(), reason: nonEmpty() },
    ),
    result: view,
  },
  /** Asks a model where the items that nobody answered are answered. It suggests passages; the person confirms each. */
  "submission.look": { params: object({ path }), result: view },
  /** What the person wrote in the statement on the use of AI, and whether they confirm it. No `text`: made from the records. */
  "submission.statement": {
    params: object({ path, confirmed: bool() }, { text: str() }),
    result: view,
  },
  /** Suggests the statement in the manuscript, before its references. */
  "submission.statement.put": {
    params: object({ path }),
    result: object({ path, proposalId: nonEmpty() }),
  },
  /**
   * Asks the agent, in this conversation, for a draft of the letter to the editor. `text`: what the conversation shows. The
   * draft comes as a suggestion of the new file `target`.
   */
  "submission.letter": {
    params: object({ ...asked }, { journal: nonEmpty(), note: nonEmpty() }),
    result: object({ target: path }),
  },
  /** The same for the answer to what the reviewers wrote. `since`: a version with a name; what changed after it goes along. */
  "submission.answer": {
    params: object({ ...asked, comments: nonEmpty() }, { since: nonEmpty() }),
    result: object({ target: path }),
  },
} as const;

export const SUBMISSION_EVENTS = {
  /** The check of this manuscript, or what it is checked against, changed. */
  "submission.changed": object({ path }),
} as const;
