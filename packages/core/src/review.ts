/**
 * The review of an important result by a panel (ADR-0079), as in a journal: a frozen subject, evidence that is nobody's
 * opinion, blind reports, the author's answers, second reports and three judges on what stays disputed.
 *
 * Pure: every function takes a review and returns the next one, or refuses with words for the person. The order of the
 * steps is here and nowhere else. Nothing here counts votes: the outcome says who holds what, and no field of it could
 * hold a score, an accept or a reject.
 */
import type { CheckOutcome, CheckRecord, RevisionRef } from "./checks.js";
import { countQuoteMatches } from "./locator.js";
import type {
  Holds,
  JudgeAnswer,
  Judgment,
  RaisedConcern,
  RefereeReport,
  SecondReport,
} from "./review-reports.js";
import { SaidError, type Sentence } from "./said.js";

export const REVIEW_SCHEMA = "kinquiria.review/1";
export const REVIEW_LEVELS = ["second_look", "review", "panel"] as const;
export type ReviewLevel = (typeof REVIEW_LEVELS)[number];
/** A claim is of the ledger; the others are files of the project. */
export const REVIEW_SUBJECT_KINDS = ["claim", "manuscript", "data", "calculation"] as const;
export type ReviewSubjectKind = (typeof REVIEW_SUBJECT_KINDS)[number];
export const REVIEW_STEPS = [
  "draft",
  "evidence",
  "reports",
  "answers",
  "second_reports",
  "judges",
  "finished",
  "cancelled",
] as const;
export type ReviewStep = (typeof REVIEW_STEPS)[number];

/** How many reviewers each level has; who may take part is the person's choice within it. */
export const REVIEWERS_OF: Readonly<
  Record<ReviewLevel, { readonly min: number; readonly max: number }>
> = {
  second_look: { min: 1, max: 1 },
  review: { min: 2, max: 5 },
  panel: { min: 3, max: 5 },
};
export const JUDGES = 3;
/** The first round, and the same panel again after a revision, twice at most. */
export const MAX_ROUNDS = 3;

export interface ReviewModel {
  readonly provider: string;
  readonly id: string;
  readonly family: string;
}
export const modelName = (model: ReviewModel): string => `${model.provider}/${model.id}`;

/** A reviewer: a speciality, written as a profile, and who plays it. */
export interface Reviewer {
  readonly id: string;
  readonly name: string;
  readonly knows: string;
  readonly asks: readonly string[];
  /** Works of the library this reviewer reads besides the subject, by qualified ref. */
  readonly reads: readonly string[];
  readonly by:
    | { readonly kind: "model"; readonly model: ReviewModel }
    | { readonly kind: "person"; readonly name: string };
}
export interface Judge {
  readonly id: string;
  readonly model: ReviewModel;
}

export interface ReviewSubject {
  readonly kind: ReviewSubjectKind;
  /** A claim's id, or a project path. */
  readonly id: string;
  readonly title: string;
}

/** One thing as it was when the round began. The text is kept beside the review; here is what it was. */
export interface FrozenItem {
  readonly id: string;
  readonly role: "subject" | "data" | "code" | "source";
  readonly title: string;
  /** `sha256:` of what was frozen. */
  readonly revision: string;
  /** Where its text is kept, relative to the review's folder; absent when nothing of it is read. */
  readonly file?: string;
  readonly given: "whole" | "part" | "not";
  /** Why it is not whole. */
  readonly reason?: string;
  /** Only this reviewer reads it (a work of their profile); absent: everyone does. */
  readonly only?: readonly string[];
  /** The ledger's record it is, at its revision there. */
  readonly entity?: RevisionRef;
}

export const EVIDENCE_KINDS = [
  "quotation",
  "locator",
  "execution",
  "reproduction",
  "value",
  "citation",
  "known_case",
  "units",
  "typed_numbers",
] as const;
/** The answer of a check that is no opinion. `not_checked` says that nothing was looked at, and why. */
export interface Evidence {
  readonly id: string;
  readonly kind: (typeof EVIDENCE_KINDS)[number];
  readonly what: string;
  readonly how: string;
  readonly outcome: "passed" | "failed" | "not_checked";
  /** The sentences of `what` and `how`, for a page to say them in the person's language; a review of before has none. */
  readonly said?: { readonly what: Sentence; readonly how: readonly Sentence[] };
}

/** What one reviewer or judge gave, or that it is missing and why. It is never filled in by anyone else. */
export type Contribution<T> = {
  readonly from: string;
  readonly at: string;
  readonly tokens?: number;
  /** In dollars, as the provider's prices say; absent when they are not known. */
  readonly cost?: number;
} & (
  | { readonly state: "done"; readonly content: T }
  | { readonly state: "missing"; readonly reason: string }
);

export interface Concern extends RaisedConcern {
  readonly id: string;
  readonly raisedBy: string;
  /** The item of the subject that holds what it points at; absent: it was not found in anything the reviewer was given. */
  readonly foundIn?: string;
}

export interface AuthorAnswer {
  readonly concern: string;
  readonly text: string;
  /** The author accepts the concern as a limitation: there is nothing left to judge between them. */
  readonly accepted?: boolean;
}

export interface EvidenceRuns {
  readonly analyses: readonly string[];
  /** Kept results: the analyses that made them run. */
  readonly kept: readonly string[];
  /** A script or a notebook that repeats a case whose result is known. */
  readonly knownCase?: string;
}

export interface ReviewRound {
  readonly number: number;
  readonly startedAt: string;
  readonly frozen: readonly FrozenItem[];
  /** After a revision: what changed since the round before, as text for the panel. */
  readonly changes?: string;
  readonly evidence: readonly Evidence[];
  /** What runs again for the evidence, of the subject as it was read: the project can be another when it runs. */
  readonly toRun?: EvidenceRuns;
  readonly reports: readonly Contribution<RefereeReport>[];
  /** What this round is about: what the reports raised, or what was still open when the revision came. */
  readonly concerns: readonly Concern[];
  readonly answers: readonly AuthorAnswer[];
  readonly answersSent?: { readonly by: string; readonly at: string };
  readonly secondReports: readonly Contribution<SecondReport>[];
  readonly judgments: readonly Contribution<JudgeAnswer>[];
  readonly finishedAt?: string;
}

export interface Review {
  readonly schema: typeof REVIEW_SCHEMA;
  readonly id: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly createdBy: string;
  readonly level: ReviewLevel;
  readonly step: ReviewStep;
  readonly subject: ReviewSubject;
  /** Files of the project the person added to what is read. */
  readonly files: readonly string[];
  /** A script or a notebook that repeats a case whose result is known: it is run with the calculation. */
  readonly knownCase?: string;
  readonly reviewers: readonly Reviewer[];
  readonly judges: readonly Judge[];
  readonly rounds: readonly ReviewRound[];
  /** What the proposal of the panel and the drafts of answers used, besides what the reviewers and judges did. */
  readonly assistance?: { readonly tokens: number; readonly cost?: number };
  /** The checks of the ledger that hold what was found, when the person recorded them. */
  readonly recorded?: {
    readonly at: string;
    readonly by: string;
    readonly checks: readonly string[];
  };
}

/** The review does not allow it now; the message is for the person. */
export class ReviewRefusal extends SaidError {}
const refuse = (text: string, values?: Sentence["values"]): never => {
  throw new ReviewRefusal(text, values);
};
const isPerson = (actor: string): boolean => actor.startsWith("human:");

export function currentRound(review: Review): ReviewRound {
  return review.rounds.at(-1) ?? refuse("The review has not started.");
}
const inRound = (review: Review, change: Partial<ReviewRound>): Review => ({
  ...review,
  rounds: [...review.rounds.slice(0, -1), { ...currentRound(review), ...change }],
});
const at = (review: Review, step: ReviewStep, text: string): void => {
  if (review.step !== step) refuse(text);
};

// ---- before it starts -------------------------------------------------------------------------------------

export function createReview(input: {
  readonly id: string;
  readonly by: string;
  readonly now: string;
  readonly level: ReviewLevel;
  readonly subject: ReviewSubject;
  readonly files?: readonly string[];
  readonly reviewers?: readonly Reviewer[];
  readonly judges?: readonly Judge[];
}): Review {
  return {
    schema: REVIEW_SCHEMA,
    id: input.id,
    createdAt: input.now,
    updatedAt: input.now,
    createdBy: input.by,
    level: input.level,
    step: "draft",
    subject: input.subject,
    files: input.files ?? [],
    reviewers: input.reviewers ?? [],
    judges: input.judges ?? [],
    rounds: [],
  };
}

export function editReview(
  review: Review,
  change: Partial<Pick<Review, "level" | "files" | "reviewers" | "judges" | "knownCase">>,
): Review {
  at(review, "draft", "The review has started: who takes part can no longer change.");
  const { knownCase, ...next } = { ...review, ...change };
  return knownCase === undefined || knownCase === "" ? next : { ...next, knownCase };
}

/** What a call to a model for the person used; it changes nothing else. */
export const addAssistance = (
  review: Review,
  used: { readonly tokens: number; readonly cost?: number },
): Review => {
  const before = review.assistance;
  const cost =
    before?.cost === undefined && used.cost === undefined
      ? {}
      : { cost: (before?.cost ?? 0) + (used.cost ?? 0) };
  return { ...review, assistance: { tokens: (before?.tokens ?? 0) + used.tokens, ...cost } };
};

/** Why the review cannot start as it is, or undefined. */
export function notReady(review: Review): Sentence | undefined {
  const { min, max } = REVIEWERS_OF[review.level];
  const count = review.reviewers.length;
  if (count < min || count > max)
    return min === max
      ? { text: "This level has one reviewer." }
      : {
          text: "This level has from {min} to {max} reviewers; there are {count}.",
          values: { min, max, count },
        };
  if (review.reviewers.some((one) => one.name.trim() === ""))
    return { text: "A reviewer has no name." };
  if (new Set(review.reviewers.map((one) => one.name.trim().toLowerCase())).size !== count)
    return { text: "Two reviewers have the same name." };
  if (review.level === "panel" && review.judges.length !== JUDGES)
    return { text: "A panel needs {count} judges.", values: { count: JUDGES } };
  return undefined;
}

const newRound = (
  number: number,
  now: string,
  frozen: readonly FrozenItem[],
  concerns: readonly Concern[],
  changes?: string,
): ReviewRound => ({
  number,
  startedAt: now,
  frozen,
  ...(changes === undefined ? {} : { changes }),
  evidence: [],
  reports: [],
  concerns,
  answers: [],
  secondReports: [],
  judgments: [],
});

/** Step 1: the subject is frozen and the review begins. Only a person starts it. */
export function startReview(
  review: Review,
  input: { readonly by: string; readonly now: string; readonly frozen: readonly FrozenItem[] },
): Review {
  at(review, "draft", "The review has already started.");
  if (!isPerson(input.by)) refuse("Only a person starts a review.");
  const missing = notReady(review);
  if (missing !== undefined) refuse(missing.text, missing.values);
  if (!input.frozen.some((item) => item.role === "subject" && item.given !== "not"))
    refuse("There is nothing to read of what is to be reviewed.");
  return {
    ...review,
    step: "evidence",
    rounds: [newRound(1, input.now, input.frozen, [])],
  };
}

/** What is known before the calculations have run again: it is seen meanwhile, and the step goes on. */
export function noteEvidence(
  review: Review,
  evidence: readonly Evidence[],
  toRun: EvidenceRuns,
): Review {
  at(review, "evidence", "The evidence of this round has already been prepared.");
  return inRound(review, { evidence, toRun });
}

/** Step 2: the checks that are no opinion are in. A later round goes to the author: its concerns are known. */
export function addEvidence(review: Review, evidence: readonly Evidence[]): Review {
  at(review, "evidence", "The evidence of this round has already been prepared.");
  const next = inRound(review, { evidence });
  return { ...next, step: currentRound(review).number === 1 ? "reports" : "answers" };
}

// ---- the contributions ------------------------------------------------------------------------------------

const done = <T>(list: readonly Contribution<T>[]) =>
  list.filter((one): one is Contribution<T> & { state: "done" } => one.state === "done");

/** With fewer valid reports than this there is no review: the missing ones are asked for again. */
const enough = (review: Review): number => (review.level === "second_look" ? 1 : 2);

/** The reviewers of the first round whose report came: only who wrote a first report writes a second. */
export const reported = (review: Review): readonly Reviewer[] => {
  const from = new Set(done(review.rounds[0]?.reports ?? []).map((one) => one.from));
  return review.reviewers.filter((one) => from.has(one.id));
};

/** Who still owes something in the present step, in order. */
export function awaited(review: Review): readonly string[] {
  const missing = (ids: readonly string[], given: readonly { readonly from: string }[]) =>
    ids.filter((id) => !given.some((one) => one.from === id));
  const round = review.rounds.at(-1);
  if (round === undefined) return [];
  if (review.step === "reports")
    return missing(
      review.reviewers.map((one) => one.id),
      round.reports,
    );
  if (review.step === "second_reports")
    return missing(
      reported(review).map((one) => one.id),
      round.secondReports,
    );
  if (review.step === "judges")
    return missing(
      review.judges.map((one) => one.id),
      round.judgments,
    );
  return [];
}

const accept = <T>(
  review: Review,
  given: readonly Contribution<T>[],
  one: Contribution<T>,
): readonly Contribution<T>[] => {
  if (given.some((other) => other.from === one.from))
    refuse("This one has already been handed in, and it is kept as it was.");
  if (!awaited(review).includes(one.from)) refuse("Nothing is expected from this one.");
  return [...given, one];
};
const finish = (review: Review, now: string): Review => ({
  ...inRound(review, { finishedAt: now }),
  step: "finished",
});

export const majorConcerns = (round: ReviewRound): readonly Concern[] =>
  round.concerns.filter((one) => one.weight === "major");

/**
 * What a reviewer is told of. A work that they have for themselves takes the place of the one that everybody has, which may be its
 * abstract or nothing: nobody is given the same work twice.
 */
export function toldTo(round: ReviewRound, reviewer: string): readonly FrozenItem[] {
  const own = round.frozen.filter((item) => item.given !== "not" && item.only?.includes(reviewer));
  const titles = new Set(own.map((item) => item.title));
  return round.frozen.filter((item) =>
    item.only === undefined ? !titles.has(item.title) : item.only.includes(reviewer),
  );
}

/** What a reviewer was given to read. */
export const readBy = (round: ReviewRound, reviewer: string): readonly FrozenItem[] =>
  toldTo(round, reviewer).filter((item) => item.given !== "not");

/** Step 3: a report, or that it is missing. `texts` are the frozen texts the reviewer read, by item. */
export function addReport(
  review: Review,
  one: Contribution<RefereeReport>,
  texts: ReadonlyMap<string, string> = new Map(),
): Review {
  at(review, "reports", "The first reports are closed.");
  const round = currentRound(review);
  const reports = accept(review, round.reports, one);
  const raised =
    one.state === "done"
      ? one.content.concerns.map((concern, i): Concern => {
          const foundIn = [...texts].find(
            ([, text]) => countQuoteMatches(text, concern.pointsAt.text) > 0,
          )?.[0];
          return {
            ...concern,
            id: `${one.from}-${i + 1}`,
            raisedBy: one.from,
            ...(foundIn === undefined ? {} : { foundIn }),
          };
        })
      : [];
  const next = inRound(review, { reports, concerns: [...round.concerns, ...raised] });
  if (awaited(next).length > 0 || done(reports).length < enough(review)) return next;
  return review.level === "panel" && majorConcerns(currentRound(next)).length > 0
    ? { ...next, step: "answers" }
    : finish(next, one.at);
}

const checkedAnswers = (review: Review, answers: readonly AuthorAnswer[]) => {
  at(review, "answers", "The answers are written after the reports and before the second ones.");
  const asked = new Set(majorConcerns(currentRound(review)).map((one) => one.id));
  if (answers.some((one) => !asked.has(one.concern)))
    refuse("An answer is for a concern that was not raised.");
  if (new Set(answers.map((one) => one.concern)).size !== answers.length)
    refuse("A concern has two answers.");
  return answers.filter((one) => one.text.trim() !== "" || one.accepted === true);
};

/** What the author has written so far; nobody of the panel sees it until it is sent. */
export const saveAnswers = (review: Review, answers: readonly AuthorAnswer[]): Review =>
  inRound(review, { answers: checkedAnswers(review, answers) });

/** Step 4: the author answers. Only the person sends an answer; what has none is sent as not answered. */
export function sendAnswers(
  review: Review,
  input: { readonly by: string; readonly now: string; readonly answers: readonly AuthorAnswer[] },
): Review {
  const answers = checkedAnswers(review, input.answers);
  if (!isPerson(input.by)) refuse("Only the person sends the answers.");
  return {
    ...inRound(review, { answers, answersSent: { by: input.by, at: input.now } }),
    step: "second_reports",
  };
}

export interface ConcernStatus {
  readonly state: "open" | "settled";
  /** Who says that it stands: those who say so in the second report, or who raised it while they have not said. */
  readonly heldBy: readonly string[];
  readonly said: readonly {
    readonly from: string;
    readonly stance: "resolved" | "not_resolved" | "changed_my_mind";
    readonly reason: string;
  }[];
  /** Who raised it withdrew it. */
  readonly withdrawn: boolean;
}

/**
 * Where a concern stands after the second reports of its round. It is settled when who raised it says so and nobody
 * else holds it. One reviewer is enough to keep it open, and a second report that never came does not close anything.
 */
export function concernStatus(round: ReviewRound, concern: Concern): ConcernStatus {
  const said = done(round.secondReports).flatMap((one) =>
    one.content.decisions
      .filter((decision) => decision.concern === concern.id)
      .map(({ stance, reason }) => ({ from: one.from, stance, reason })),
  );
  const own = said.find((one) => one.from === concern.raisedBy);
  const holding = said.filter((one) => one.stance === "not_resolved").map((one) => one.from);
  const heldBy =
    own === undefined && !holding.includes(concern.raisedBy)
      ? [concern.raisedBy, ...holding]
      : holding;
  return {
    state: heldBy.length === 0 ? "settled" : "open",
    heldBy,
    said,
    withdrawn: own?.stance === "changed_my_mind",
  };
}

export const openConcerns = (round: ReviewRound): readonly Concern[] =>
  majorConcerns(round).filter((one) => concernStatus(round, one).state === "open");

/** What the judges weigh: what is still open and the author does not accept. */
export const disputedConcerns = (round: ReviewRound): readonly Concern[] =>
  openConcerns(round).filter(
    (one) => !round.answers.some((answer) => answer.concern === one.id && answer.accepted === true),
  );

/** Step 5: a second report, or that it is missing. The first one stays as it was. */
export function addSecondReport(review: Review, one: Contribution<SecondReport>): Review {
  at(review, "second_reports", "The second reports are written after the author's answers.");
  const secondReports = accept(review, currentRound(review).secondReports, one);
  const next = inRound(review, { secondReports });
  if (awaited(next).length > 0 || done(secondReports).length === 0) return next;
  return disputedConcerns(currentRound(next)).length > 0
    ? { ...next, step: "judges" }
    : finish(next, one.at);
}

/** Step 6: what one judge says of each disputed concern, or that it is missing. */
export function addJudgments(review: Review, one: Contribution<JudgeAnswer>): Review {
  at(
    review,
    "judges",
    "The judges read after the second reports, and only what is still disputed.",
  );
  const judgments = accept(review, currentRound(review).judgments, one);
  const next = inRound(review, { judgments });
  return awaited(next).length > 0 || done(judgments).length === 0 ? next : finish(next, one.at);
}

/** Stops it for good. What was handed in is kept. */
export function cancelReview(review: Review): Review {
  if (review.step === "finished" || review.step === "cancelled") refuse("The review has ended.");
  if (review.step === "draft") refuse("The review has not started.");
  return { ...review, step: "cancelled" };
}

/** Asks again for what is missing, while nobody has read on from it; undefined when there is nothing to ask for. */
export function askAgain(review: Review): Review | undefined {
  const round = review.rounds.at(-1);
  if (round === undefined) return undefined;
  const { finishedAt: _ended, ...rest } = round;
  const back = (step: ReviewStep, change: Partial<ReviewRound>): Review => ({
    ...review,
    step,
    rounds: [...review.rounds.slice(0, -1), { ...rest, ...change }],
  });
  const lacks = (list: readonly Contribution<unknown>[]) =>
    list.some((one) => one.state === "missing");
  const { step } = review;
  if (lacks(round.judgments) && (step === "judges" || step === "finished"))
    return back("judges", { judgments: done(round.judgments) });
  if (lacks(round.secondReports) && step === "second_reports")
    return back("second_reports", { secondReports: done(round.secondReports) });
  if (
    round.number === 1 &&
    lacks(round.reports) &&
    (step === "reports" || step === "answers" || (step === "finished" && !round.answersSent))
  )
    return back("reports", { reports: done(round.reports) });
  return undefined;
}

/**
 * After a revision, the same panel sees only what is still open and what changed; twice at most. The concerns of the
 * new round are the open ones, and no new first report is written.
 */
export function reviseReview(
  review: Review,
  input: {
    readonly by: string;
    readonly now: string;
    readonly frozen: readonly FrozenItem[];
    readonly changes: string;
  },
): Review {
  at(review, "finished", "The panel looks again only when the round has finished.");
  if (!isPerson(input.by)) refuse("Only a person asks the panel to look again.");
  const reason = notRevisable(review);
  if (reason !== undefined) refuse(reason.text, reason.values);
  const before = currentRound(review);
  const revisions = (items: readonly FrozenItem[]) =>
    items.map((item) => `${item.role} ${item.title} ${item.revision}`).sort();
  if (revisions(before.frozen).join("\n") === revisions(input.frozen).join("\n"))
    refuse("Nothing has changed since the panel read it.");
  const { recorded: _of, ...rest } = review;
  return {
    ...rest,
    step: "evidence",
    rounds: [
      ...review.rounds,
      newRound(before.number + 1, input.now, input.frozen, openConcerns(before), input.changes),
    ],
  };
}
/** Why the panel cannot look again at this review, or undefined. */
export function notRevisable(review: Review): Sentence | undefined {
  if (review.step !== "finished") return { text: "The review has not finished." };
  if (review.level !== "panel") return { text: "Only a panel looks again at what is open." };
  if (openConcerns(currentRound(review)).length === 0) return { text: "No concern is open." };
  if (review.rounds.length >= MAX_ROUNDS)
    return {
      text: "The panel has looked again {count} times. Another look needs a new review.",
      values: { count: MAX_ROUNDS - 1 },
    };
  return undefined;
}

// ---- who takes part ---------------------------------------------------------------------------------------

/**
 * `count` models out of the person's list, spread over the families: each place takes the family used least so far and,
 * in it, the model used least, in the person's order.
 */
export function spreadModels(
  models: readonly ReviewModel[],
  count: number,
): readonly ReviewModel[] {
  const chosen: ReviewModel[] = [];
  const family = (model: ReviewModel) => model.family.toLowerCase();
  const uses = (test: (model: ReviewModel) => boolean) => chosen.filter(test).length;
  while (models.length > 0 && chosen.length < count) {
    let best = models[0] as ReviewModel;
    const rank = (model: ReviewModel) => [
      uses((one) => family(one) === family(model)),
      uses((one) => modelName(one) === modelName(model)),
    ];
    for (const model of models) {
      const [a = 0, b = 0] = rank(model);
      const [c = 0, d = 0] = rank(best);
      if (a < c || (a === c && b < d)) best = model;
    }
    chosen.push(best);
  }
  return chosen;
}

export interface Participation {
  readonly reviewers: number;
  readonly people: number;
  readonly models: number;
  readonly families: number;
  /** The families that play more than one speciality, with who they play. */
  readonly shared: readonly { readonly family: string; readonly reviewers: readonly string[] }[];
  readonly words: string;
}
const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** How many models and families take part, in words: several specialities of one model are not several experts. */
export function participation(review: Pick<Review, "level" | "reviewers">): Participation {
  const byModel = review.reviewers.flatMap((one) =>
    one.by.kind === "model" ? [{ name: one.name, model: one.by.model }] : [],
  );
  const people = review.reviewers.length - byModel.length;
  const models = new Set(byModel.map((one) => modelName(one.model))).size;
  const families = new Map<string, { family: string; reviewers: string[] }>();
  for (const { name, model } of byModel) {
    const key = model.family.toLowerCase();
    const entry = families.get(key) ?? { family: model.family, reviewers: [] };
    entry.reviewers.push(name);
    families.set(key, entry);
  }
  const shared = [...families.values()].filter((one) => one.reviewers.length > 1);
  const by = byModel.length;
  const words = [
    ...(by === 0
      ? []
      : by === 1
        ? ["One reviewer, a model. It is one opinion."]
        : [
            `${count(by, "reviewer")} played by ${count(models, "model")} of ${count(families.size, "family", "families")}.`,
            families.size === 1
              ? "They are of one family and can share the same mistakes: when they agree it is not proof."
              : "They can still share the same mistakes: when they agree it is not proof.",
          ]),
    ...(by < 2
      ? []
      : shared.map(
          (one) =>
            `${one.reviewers.join(", ")} are the same family of models, ${one.family}, not ${one.reviewers.length} experts.`,
        )),
    ...(people === 0
      ? []
      : [
          `${count(people, "person", "people")} also review${people === 1 ? "s" : ""} it; their reports are shown apart.`,
        ]),
  ].join(" ");
  return {
    reviewers: review.reviewers.length,
    people,
    models,
    families: families.size,
    shared,
    words,
  };
}

/** The calls to models and the tokens a first round takes: at least when nobody has a major concern, at most when all are disputed. */
export function expectedWork(
  review: Pick<Review, "level" | "reviewers" | "judges">,
  characters: number,
): {
  readonly calls: { readonly least: number; readonly most: number };
  readonly tokens: { readonly least: number; readonly most: number };
} {
  const readers = review.reviewers.filter((one) => one.by.kind === "model").length;
  // About four characters to a token; a report is some 3000 tokens with what the model thinks before it.
  const material = Math.ceil(characters / 4) + 1500;
  const report = 3000;
  const reports = readers * (material + report);
  const others = review.reviewers.length * 1500;
  const second = readers * (material + others + report);
  const judges = review.judges.length * (material + 2 * others + report);
  const panel = review.level === "panel";
  return {
    calls: { least: readers, most: readers + (panel ? readers + review.judges.length : 0) },
    tokens: { least: reports, most: reports + (panel ? second + judges : 0) },
  };
}

// ---- the outcome ------------------------------------------------------------------------------------------

export interface OutcomeConcern extends Concern {
  readonly status: ConcernStatus;
  /** The round it was last looked at in. */
  readonly round: number;
  readonly answer?: AuthorAnswer;
  readonly judgments: readonly (Omit<Judgment, "concern"> & { readonly from: string })[];
}
/** An editor's letter as data: what each one holds and why. It has no place for a score, a vote, an accept or a reject. */
export interface ReviewOutcome {
  /** The questions that every report answers the same way. Computed, not told by a model. */
  readonly agreed: readonly { readonly question: "design" | "analysis"; readonly holds: Holds }[];
  readonly open: readonly OutcomeConcern[];
  readonly settled: readonly OutcomeConcern[];
  readonly minor: readonly Concern[];
  /** What a reviewer could not judge, with who said it. */
  readonly notJudged: readonly { readonly text: string; readonly from: string }[];
  /** A check that failed: no opinion takes it away. */
  readonly failedEvidence: readonly Evidence[];
  readonly missing: readonly {
    readonly from: string;
    readonly what: "report" | "second_report" | "judgments";
    readonly round: number;
    readonly reason: string;
  }[];
}

export function composeOutcome(review: Review): ReviewOutcome {
  const first = review.rounds[0] ?? currentRound(review);
  const last = currentRound(review);
  const reports = done(first.reports);
  const agreed = (["design", "analysis"] as const).flatMap((question) => {
    const holds = new Set(reports.map((one) => one.content[question].holds));
    const [only] = holds;
    return reports.length > 1 && holds.size === 1 && only !== undefined
      ? [{ question, holds: only }]
      : [];
  });
  const concerns = majorConcerns(first).map((concern): OutcomeConcern => {
    const round =
      review.rounds.findLast((one) => one.concerns.some((c) => c.id === concern.id)) ?? first;
    const answer = round.answers.find((one) => one.concern === concern.id);
    return {
      ...concern,
      status: concernStatus(round, concern),
      round: round.number,
      ...(answer === undefined || round.answersSent === undefined ? {} : { answer }),
      judgments: done(round.judgments).flatMap((one) =>
        one.content.judgments
          .filter((judgment) => judgment.concern === concern.id)
          .map(({ concern: _same, ...judgment }) => ({ ...judgment, from: one.from })),
      ),
    };
  });
  const missing = review.rounds.flatMap((round) =>
    (
      [
        ["report", round.reports],
        ["second_report", round.secondReports],
        ["judgments", round.judgments],
      ] as const
    ).flatMap(([what, list]) =>
      (list as readonly Contribution<unknown>[]).flatMap((one) =>
        one.state === "missing"
          ? [{ from: one.from, what, round: round.number, reason: one.reason }]
          : [],
      ),
    ),
  );
  return {
    agreed,
    open: concerns.filter((one) => one.status.state === "open"),
    settled: concerns.filter((one) => one.status.state === "settled"),
    minor: first.concerns.filter((one) => one.weight === "minor"),
    notJudged: reports.flatMap((one) =>
      one.content.cannotJudge.map((text) => ({ text, from: one.from })),
    ),
    failedEvidence: last.evidence.filter((one) => one.outcome === "failed"),
    missing,
  };
}

const CHECK_OF: Readonly<Record<Judgment["position"], CheckOutcome>> = {
  concern_stands: "fail",
  answer_supported: "pass",
  cannot_be_settled: "inconclusive",
};

/**
 * What a finished review found, as checks of the ledger (ADR-0001): one for each report, one for each concern its
 * reviewer still holds, one for each judgment, also where they disagree, and none that sums them up. In order from
 * what passed to what failed: the ledger shows the newest check of a dimension, and an open concern must not be hidden
 * by a favourable one recorded with it.
 */
export function reviewChecks(review: Review): readonly CheckRecord[] {
  at(review, "finished", "Only a finished review is recorded.");
  const last = currentRound(review);
  const subject = last.frozen.find((item) => item.role === "subject")?.entity;
  if (subject === undefined)
    return refuse(
      "Only the review of a claim is recorded in the ledger; this one is kept as it is.",
    );
  const inputs = last.frozen.flatMap((item) =>
    item.entity === undefined || item.role === "subject" ? [] : [item.entity],
  );
  const { words } = participation(review);
  const outcome = composeOutcome(review);
  const cut = (text: string) => (text.length > 1500 ? `${text.slice(0, 1499)}…` : text);
  const check = (
    procedure: string,
    by: Reviewer | Judge,
    result: CheckOutcome,
    reason: string,
    exposure: "blind" | "exposed",
  ): Omit<CheckRecord, "id"> => ({
    dimension: "methodological-assessment",
    subject,
    inputs,
    procedure: { id: procedure, version: "1" },
    performedBy: {
      ...("name" in by && by.by.kind === "person"
        ? { id: `reviewer:${by.by.name}` }
        : {
            id: `agent:${"name" in by ? by.name : by.id}`,
            model: modelName(
              "name" in by ? (by.by as { readonly model: ReviewModel }).model : by.model,
            ),
          }),
      exposure,
    },
    outcome: result,
    reason: cut(reason),
    limitations: [`One opinion of review ${review.id}. ${words}`],
    evidence: `review ${review.id}, round ${last.number}`,
  });
  const reviewer = (id: string) => review.reviewers.find((one) => one.id === id) as Reviewer;
  const holdsOf = (report: RefereeReport): CheckOutcome => {
    const answers = [report.design.holds, report.analysis.holds];
    return answers.includes("no")
      ? "fail"
      : answers.every((one) => one === "yes")
        ? "pass"
        : "inconclusive";
  };
  const checks = [
    ...done(review.rounds[0]?.reports ?? []).map((one) => {
      const { design, analysis } = one.content;
      return check(
        "review-report",
        reviewer(one.from),
        // Its own open concern outweighs what the report said before it.
        holdsOf(one.content) === "pass" &&
          outcome.open.some((concern) => concern.status.heldBy.includes(one.from))
          ? "inconclusive"
          : holdsOf(one.content),
        `Design: ${design.text} Analysis: ${analysis.text}`,
        "blind",
      );
    }),
    ...outcome.open.flatMap((concern) => [
      ...concern.status.heldBy.map((id) =>
        check(
          "review-concern",
          reviewer(id),
          "fail",
          `Open concern: ${concern.title}. ${concern.status.said.find((one) => one.from === id)?.reason ?? concern.why}`,
          "exposed",
        ),
      ),
      ...concern.judgments.map((judgment) =>
        check(
          "review-judgment",
          review.judges.find((one) => one.id === judgment.from) as Judge,
          CHECK_OF[judgment.position],
          `On the concern “${concern.title}”: ${judgment.reason}`,
          "exposed",
        ),
      ),
    ]),
  ];
  const order: readonly CheckOutcome[] = ["pass", "inconclusive", "fail"];
  return checks
    .sort((a, b) => order.indexOf(a.outcome) - order.indexOf(b.outcome))
    .map((one, i) => ({
      id: `${review.id}-${last.number}-${String(i + 1).padStart(3, "0")}`,
      ...one,
    }));
}
