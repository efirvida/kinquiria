/** The review of a result by a panel (ADR-0079): the protocol schemas. Browser-safe: no Node or harness import. */
import {
  anything,
  array,
  bool,
  type Infer,
  int,
  nonEmpty,
  num,
  object,
  oneOf,
  record,
  type Schema,
  str,
  variants,
} from "./schema.js";

/** A sentence for the person, and what goes in it, for the page to say it in their language. */
const sentence = object({ text: nonEmpty() }, { values: record(anything()) });
const LEVELS = ["second_look", "review", "panel"] as const;
const level = oneOf(LEVELS);
const step = oneOf([
  "draft",
  "evidence",
  "reports",
  "answers",
  "second_reports",
  "judges",
  "finished",
  "cancelled",
] as const);
const subject = object({
  kind: oneOf(["claim", "manuscript", "data", "calculation"] as const),
  /** A claim's id, or a project path: the main file of a manuscript, a table, a script or a notebook. */
  id: nonEmpty(),
});
const titled = object({
  kind: oneOf(["claim", "manuscript", "data", "calculation"] as const),
  id: nonEmpty(),
  title: str(),
});
const model = object({ provider: nonEmpty(), id: nonEmpty(), family: nonEmpty() });
const profile = {
  name: nonEmpty(),
  knows: str(),
  /** What this reviewer always asks. */
  asks: array(nonEmpty()),
  /** Works of the library they read besides the subject, by qualified ref. */
  reads: array(nonEmpty()),
};
const reviewer = object({
  id: nonEmpty(),
  ...profile,
  by: variants("kind", {
    model: object({ model }),
    person: object({ name: nonEmpty() }),
  }),
});
const judge = object({ id: nonEmpty(), model });

const holds = oneOf(["yes", "partly", "no", "cannot_tell"] as const);
const answered = object({ holds, text: nonEmpty() });
const raised = {
  weight: oneOf(["major", "minor"] as const),
  title: nonEmpty(),
  pointsAt: object({
    kind: oneOf(["passage", "number", "figure"] as const),
    text: nonEmpty(),
  }),
  why: nonEmpty(),
  settles: nonEmpty(),
};
const report = object({
  claimed: nonEmpty(),
  design: answered,
  analysis: answered,
  otherExplanations: nonEmpty(),
  missing: nonEmpty(),
  needed: nonEmpty(),
  concerns: array(object(raised)),
  cannotJudge: array(nonEmpty()),
});
const stance = oneOf(["resolved", "not_resolved", "changed_my_mind"] as const);
const secondReport = object({
  decisions: array(object({ concern: nonEmpty(), stance, reason: nonEmpty() })),
});
const position = oneOf(["concern_stands", "answer_supported", "cannot_be_settled"] as const);
const answer = object({ concern: nonEmpty(), text: str() }, { accepted: bool() });
/** `foundIn` absent: what it points at was not found in what the reviewer read. The concern is kept all the same. */
const concern = {
  id: nonEmpty(),
  raisedBy: nonEmpty(),
  ...raised,
};
const concernOptional = { foundIn: nonEmpty() };

const frozen = object(
  {
    id: nonEmpty(),
    role: oneOf(["subject", "data", "code", "source"] as const),
    title: nonEmpty(),
    revision: nonEmpty(),
    given: oneOf(["whole", "part", "not"] as const),
  },
  {
    /** Why it is not whole. */
    reason: nonEmpty(),
    /** The reviewers who read it; absent when all do. */
    only: array(nonEmpty()),
  },
);
const evidence = object(
  {
    id: nonEmpty(),
    kind: oneOf([
      "quotation",
      "locator",
      "execution",
      "reproduction",
      "value",
      "citation",
      "known_case",
      "units",
      "typed_numbers",
    ] as const),
    what: nonEmpty(),
    how: nonEmpty(),
    outcome: oneOf(["passed", "failed", "not_checked"] as const),
  },
  { said: object({ what: sentence, how: array(sentence) }) },
);

/** What one reviewer or judge of a step has done: `state` is `waiting` for a place, a person or a restart. */
const part = object(
  {
    from: nonEmpty(),
    state: oneOf(["waiting", "reading", "done", "missing"] as const),
  },
  {
    /** When it began to read. */
    since: nonEmpty(),
    at: nonEmpty(),
    /** Why it is missing. */
    reason: nonEmpty(),
    tokens: int(),
    cost: num(),
  },
);
const said = <T>(content: Schema<T>) => array(object({ from: nonEmpty(), content }));

const round = object(
  {
    number: int(),
    startedAt: nonEmpty(),
    frozen: array(frozen),
    evidence: array(evidence),
    reports: array(part),
    /** What this round is about. Empty until every first report is in, so that nobody of the panel is swayed. */
    concerns: array(object(concern, concernOptional)),
    answers: array(answer),
    secondReports: array(part),
    judgments: array(part),
  },
  {
    /** What changed since the round before, as lines that start with `+` and `-`. */
    changes: str(),
    answersSentAt: nonEmpty(),
    finishedAt: nonEmpty(),
  },
);

const outcomeConcern = object(
  {
    ...concern,
    round: int(),
    /** Who says that it stands: one is enough to keep it open. */
    heldBy: array(nonEmpty()),
    said: array(object({ from: nonEmpty(), stance, reason: nonEmpty() })),
    /** Who raised it withdrew it. */
    withdrawn: bool(),
    judgments: array(
      object({ from: nonEmpty(), position, reason: nonEmpty() }, { quote: nonEmpty() }),
    ),
  },
  { ...concernOptional, answer },
);

const range = object({ least: int(), most: int() });
const participation = object({
  reviewers: int(),
  people: int(),
  models: int(),
  families: int(),
  shared: array(object({ family: nonEmpty(), reviewers: array(nonEmpty()) })),
  /** The same in words, with what it does not prove. */
  words: str(),
});

const review = object(
  {
    id: nonEmpty(),
    createdAt: nonEmpty(),
    updatedAt: nonEmpty(),
    level,
    step,
    subject: titled,
    files: array(nonEmpty()),
    reviewers: array(reviewer),
    judges: array(judge),
    participation,
    rounds: array(round),
    /** Calls to models are running now. */
    running: bool(),
    used: object({ tokens: int() }, { cost: num() }),
  },
  {
    /** A script or a notebook that repeats a case whose result is known; it is run with the calculation. */
    knownCase: nonEmpty(),
    /** A draft: what it would read and take, or `problem`, why it cannot start. Nothing has been asked of a model. */
    before: object(
      {},
      {
        problem: sentence,
        calls: range,
        tokens: range,
        frozen: array(frozen),
        evidence: array(evidence),
        /** The analyses that are run again, in a copy of the project, before anyone reads. */
        runs: array(nonEmpty()),
      },
    ),
    /** `reviews.resume` has something to do: a part was cut short by closing the application, or is missing. */
    resumable: oneOf(["interrupted", "missing"] as const),
    /** The first reports, once all are in; those of people are the ones whose reviewer is `by` a person. */
    reports: said(report),
    outcome: object({
      agreed: array(object({ question: oneOf(["design", "analysis"] as const), holds })),
      open: array(outcomeConcern),
      settled: array(outcomeConcern),
      minor: array(object(concern, concernOptional)),
      notJudged: array(object({ text: nonEmpty(), from: nonEmpty() })),
      failedEvidence: array(evidence),
      missing: array(
        object({
          from: nonEmpty(),
          what: oneOf(["report", "second_report", "judgments"] as const),
          round: int(),
          reason: nonEmpty(),
        }),
      ),
    }),
    /** Why the panel cannot look again at what is open; absent when it can (only a finished review has either). */
    revision: object({ allowed: bool() }, { reason: sentence }),
    recorded: object({ at: nonEmpty(), checks: array(nonEmpty()) }),
  },
);
export type ReviewView = Infer<typeof review>;
export type RoundView = Infer<typeof round>;
export type PartView = Infer<typeof part>;

const id = nonEmpty();
const onReview = object({ id });

export const REVIEW_METHODS = {
  /** The reviews of the project, the newest first; `unreadable` are the ids whose file cannot be read. */
  "reviews.list": {
    params: object({}, { subject }),
    result: object({
      reviews: array(
        object(
          {
            id,
            subject: titled,
            level,
            step,
            createdAt: nonEmpty(),
            updatedAt: nonEmpty(),
            running: bool(),
            rounds: int(),
          },
          {
            /** Major concerns still open; present when it is finished. */
            open: int(),
            /** Major concerns without an answer; present while the answers are awaited. */
            toAnswer: int(),
          },
        ),
      ),
      unreadable: array(nonEmpty()),
    }),
  },
  /** One review whole. `not_found`; `rejected` when its file cannot be read. */
  "reviews.get": { params: onReview, result: review },
  /** A text as it was frozen, for a person who reviews. `not_found` when nothing of the item was given. */
  "reviews.text": {
    params: object({ id, item: nonEmpty() }, { round: int() }),
    result: object({ title: nonEmpty(), text: str() }),
  },
  /**
   * A draft: nothing is frozen and no model is called. *Second look* and *Review* come with their reviewers, one for each
   * model that Settings gives to Reviewing (two at least), spread over the families; a *Panel* has no reviewers until
   * `reviews.propose` or `reviews.edit`. `files` are the data and code to read besides the subject. Errors:
   * `not_found`, `rejected` (nothing to read, or too long), `model_not_chosen`.
   */
  "reviews.create": {
    params: object({ subject, level }, { files: array(nonEmpty()) }),
    result: review,
  },
  /**
   * Asks the agent's model for a panel (one call) and puts it in the draft, in the place of the reviewers it had; people
   * stay. `rejected` when the answer is not a panel: the draft is as it was.
   */
  "reviews.propose": { params: onReview, result: review },
  /**
   * Changes a draft. `reviewers` replaces the list: one without `id` is new, one without `by` gets a model of Settings.
   * A level brings its own judges, and its own reviewers when none are given.
   */
  "reviews.edit": {
    params: object(
      { id },
      {
        level,
        files: array(nonEmpty()),
        /** Empty for none. */
        knownCase: str(),
        reviewers: array(
          object(profile, {
            id: nonEmpty(),
            by: variants("kind", {
              model: object({ model }),
              person: object({ name: nonEmpty() }),
            }),
          }),
        ),
        judges: array(model),
      },
    ),
    result: review,
  },
  /** Throws a draft away. `rejected` for a review that started: it is kept. */
  "reviews.discard": { params: onReview, result: object({}) },
  /**
   * The person has read the expected calls and tokens and starts it: freezes the subject, prepares the evidence and asks
   * for the reports. Answers when the reading has begun; `review.changed` tells each step.
   */
  "reviews.start": { params: onReview, result: review },
  /** Ends it for good and stops the calls that run. What was handed in is kept. */
  "reviews.cancel": { params: onReview, result: review },
  /** Asks for what is awaited and nobody is writing (`interrupted`), or again for what is `missing`. */
  "reviews.resume": { params: onReview, result: review },
  /** The report of a person who sits on the panel, in the same shape as the others. */
  "reviews.report": { params: object({ id, reviewer: nonEmpty(), report }), result: review },
  /** The second report of a person: one decision for each major concern of the round. */
  "reviews.secondReport": {
    params: object({ id, reviewer: nonEmpty(), report: secondReport }),
    result: review,
  },
  /** Goes on without a person who will not hand in what is awaited: shown as missing. */
  "reviews.skip": { params: object({ id, reviewer: nonEmpty() }), result: review },
  /** Keeps what the author has written so far; nobody of the panel sees it. */
  "reviews.answers.save": { params: object({ id, answers: array(answer) }), result: review },
  /** A draft of one answer by the agent's model (one call), to a concern and to others that say the same. It is not saved nor sent. */
  "reviews.answers.draft": {
    params: object({ id, concern: nonEmpty() }, { also: array(nonEmpty()) }),
    result: object({ text: nonEmpty() }),
  },
  /** The person sends the answers. A major concern without one is sent as not answered. The second reports begin. */
  "reviews.answers.send": { params: object({ id, answers: array(answer) }), result: review },
  /**
   * After a revision: freezes the subject again for the same panel, which sees the open concerns and what changed. Goes to
   * the author's answers. `rejected` when nothing changed, nothing is open, or it has looked again twice.
   */
  "reviews.revise": { params: onReview, result: review },
  /**
   * Records a finished review of a claim in the ledger: each report, each open concern and each judgment is a check of its
   * own on the revision that was read. None sums them up. `rejected` for another subject, a draft claim or a second time.
   */
  "reviews.record": { params: onReview, result: review },
} as const;

export const REVIEW_EVENTS = {
  /** A review was created, changed, advanced or thrown away: read it again. */
  "review.changed": object({ id: nonEmpty() }),
} as const;
