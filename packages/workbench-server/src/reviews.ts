/**
 * Reviews by a panel (ADR-0079): what the page of a review asks for. The rules of the steps are in the core; here a review
 * is read, moved and written, and its reviewers and judges are run.
 *
 * Every change is written before anything else happens, so a review that was closed in the middle goes on from there. A
 * call that ran when the application closed left nothing: its part is still awaited and the person asks for it again.
 */
import {
  addAssistance,
  addEvidence,
  addJudgments,
  addReport,
  addSecondReport,
  askAgain,
  awaited,
  type Contribution,
  cancelReview,
  composeOutcome,
  createReview,
  currentRound,
  type EvidenceRuns,
  editReview,
  expectedWork,
  JUDGES,
  majorConcerns,
  noteEvidence,
  notReady,
  notRevisable,
  openConcerns,
  type PanelProposal,
  participation,
  REVIEWERS_OF,
  type RefereeReport,
  type Review,
  type Reviewer,
  type ReviewLevel,
  type ReviewModel,
  type ReviewRound,
  type ReviewSubject,
  readBy,
  reported,
  reviewChecks,
  reviseReview,
  type SecondReport,
  saveAnswers,
  sendAnswers,
  spreadModels,
  startReview,
  validateRefereeReport,
  validateSecondReport,
} from "@kinquiria/core";
import { personActorId } from "@kinquiria/core/person";
import {
  answerDraftTask,
  type Briefing,
  childThinking,
  createReviewStore,
  DelegationService,
  judgeTask,
  NestedRuntime,
  panelProposalTask,
  type ReviewTask,
  type RunResult,
  readProject,
  recordChecks,
  refereeTask,
  secondReportTask,
  type TaskUsage,
  type Thinking,
} from "@kinquiria/harness";
import { ClaimBook, lineDiff } from "@kinquiria/ledger";
import type { AgentOptions, OpenModels } from "./agent-setup.js";
import {
  cannotYet,
  domainAsync,
  InvalidParams,
  MethodError,
  modelNotChosen,
  refusal,
  safeMessage,
  saidRefusal,
} from "./errors.js";
import type { Methods, WorkKind } from "./methods.js";
import type { WorkbenchEvent } from "./protocol.js";
import type { ResultsCheckService } from "./results-check.js";
import { withRuns } from "./review-again.js";
import { type FreezeOptions, type Frozen, freezeSubject } from "./review-freeze.js";
import type { PartView, ReviewView, RoundView } from "./review-methods.js";
import { chosenOf, type createRoutingService, routeOf } from "./routing.js";

/** What a reviewer without a speciality is told: the levels where all answer the same questions. */
const GENERAL = {
  knows: "The field of the work, its methods and the usual ways in which such results fail.",
  asks: [
    "Can the design answer the question?",
    "Do the data and the analysis support the conclusion as it is written?",
    "What else would give the same result?",
  ],
  reads: [],
};
/** What the calculations of a review have to end; after it the review goes on and says that they had not. */
const MOST_MINUTES = 30;
const NO_RUNS: EvidenceRuns = { analyses: [], kept: [] };
const NOTHING_RAN = { runs: [], left: [], minutes: MOST_MINUTES, frozen: new Map() };
const MAX_LIBRARY = 200;
const PROPOSAL_CHARS = 20_000;
const MAX_CHANGE_LINES = 400;

export interface ReviewServiceOptions {
  readonly projectDir: string;
  readonly now: () => Date;
  readonly emit: (event: WorkbenchEvent) => void;
  readonly agent: AgentOptions;
  readonly routing: Pick<ReturnType<typeof createRoutingService>, "get">;
  /** Told what each reading and each judging used, for the sums of Settings. */
  readonly spent?: (work: WorkKind, usage: TaskUsage) => void;
  /** Grows with every change of the project. */
  revision(): number;
  readonly freeze: FreezeOptions;
  /** Runs calculations again in a copy of the project, and which these are. */
  readonly again: Pick<ResultsCheckService, "again" | "analysesOf" | "leftOf">;
  /** Works that a reviewer could read, for the proposal of a panel. */
  library(limit: number): readonly { readonly ref: string; readonly title: string }[];
  /** Whether the ledger at this root may be written. */
  writable(libraryId: string): boolean;
}
type Params<M extends keyof Methods> = Methods[M]["params"];
type Usage = { readonly tokens?: number; readonly cost?: number };
interface Job {
  stopped: boolean;
  /** Something moved the review while this one was ending: it looks once more. */
  again: boolean;
  /** When each part began to read. */
  readonly since: Map<string, string>;
  readonly runs: Set<() => void>;
  done: Promise<void>;
}

/** How many major concerns the person has not answered yet. */
const unanswered = (round: ReviewRound): number => {
  const said = new Set(
    round.answers.filter(({ text }) => text.trim() !== "").map(({ concern }) => concern),
  );
  return majorConcerns(round).filter(({ id }) => !said.has(id)).length;
};

export function createReviewsService(options: ReviewServiceOptions) {
  const store = createReviewStore(options.projectDir);
  const jobs = new Map<string, Job>();
  let closing = false;
  const stamp = () => options.now().toISOString();

  const read = (id: string): Review => {
    if (!/^R-\d{4,}$/.test(id)) throw refusal("not_found", "no review {id}", { id });
    const review = store.read(id);
    if (review === undefined) throw refusal("not_found", "no review {id}", { id });
    return review;
  };
  /** Reads, changes and writes in one go; nothing awaits in between, so two parts that end together both count. */
  const update = (id: string, change: (review: Review) => Review): Review => {
    let next: Review;
    try {
      next = { ...change(read(id)), updatedAt: stamp() };
    } catch (error) {
      throw saidRefusal(error);
    }
    store.write(next);
    options.emit({ event: "review.changed", data: { id } });
    return next;
  };

  // ---- the models of Settings --------------------------------------------------------------------------------

  const rows = () => options.routing.get({ scope: "project" });
  /** The models of a kind of work; with none chosen, the agent's. */
  const modelsOf = (kind: WorkKind): readonly ReviewModel[] => {
    const route = routeOf(rows().rows, kind);
    const chosen = chosenOf(route);
    if (chosen.length > 0) return chosen;
    if (options.agent.available?.() === false)
      throw refusal("agent_unavailable", "No agent is connected.");
    throw modelNotChosen();
  };
  const thinkingOf = (kind: WorkKind): Thinking =>
    childThinking(rows().rows.find((row) => row.kind === kind)?.thinking.value ?? undefined) ??
    "medium";
  const openModels = async (): Promise<OpenModels> => {
    if (options.agent.openModels === undefined || options.agent.available?.() === false)
      throw refusal("agent_unavailable", "No agent is connected.");
    try {
      return await options.agent.openModels();
    } catch (error) {
      throw new MethodError("agent_unavailable", (error as Error).message);
    }
  };
  const needConnected = (models: OpenModels, wanted: readonly ReviewModel[]): void => {
    const away = wanted.find((one) => !models.reaches(one.provider));
    if (away !== undefined)
      throw refusal(
        "agent_unavailable",
        "The model {id} cannot be used: connect {provider} in Settings, or choose another model.",
        { id: away.id, provider: away.provider },
      );
  };
  const spent = (kind: WorkKind, { usage }: RunResult): void => {
    if (usage !== undefined) options.spent?.(kind, usage);
  };
  const delegation = (id: string, models: OpenModels) =>
    new DelegationService(new NestedRuntime(models.ask), {
      ceiling: childThinking(rows().ceiling.value) ?? "medium",
      artifactDir: store.invalidDir(id),
    });
  const launch = async (
    service: DelegationService,
    task: ReviewTask,
    posture: "reviewer" | "judge",
    model: ReviewModel,
    thinking: Thinking,
  ): Promise<{ runId: string }> => {
    options.agent.guardPrompt?.(task.brief);
    return (await service.delegate({
      posture,
      ...task,
      model: `${model.provider}/${model.id}`,
      thinking,
      context: "fresh",
      background: true,
      cwd: options.projectDir,
      // The person asked for this review: the same reading by another judge, or again, is what they want.
      personApprovedOverride: true,
    })) as { runId: string };
  };
  /** One call for the person with the agent's own model, outside the steps. */
  const assist = async <T>(id: string, task: ReviewTask): Promise<T> => {
    const models = await openModels();
    try {
      const [model] = modelsOf("conversation") as [ReviewModel];
      needConnected(models, [model]);
      const service = delegation(id, models);
      const { runId } = await launch(service, task, "reviewer", model, thinkingOf("conversation"));
      const result = await service.wait(runId);
      spent("reviewing", result);
      if (result.usage !== undefined) update(id, (one) => addAssistance(one, usageOf(result)));
      if (result.status !== "completed")
        throw new MethodError("rejected", reasonOf(result, "The model"));
      return result.report as T;
    } finally {
      await models.close();
    }
  };

  // ---- who takes part ----------------------------------------------------------------------------------------

  const judgesFor = (level: ReviewLevel) =>
    level === "panel"
      ? spreadModels(modelsOf("judging"), JUDGES).map((model, i) => ({ id: `j${i + 1}`, model }))
      : [];
  const generalReviewers = (level: ReviewLevel): Reviewer[] => {
    if (level === "panel") return [];
    const chosen = modelsOf("reviewing");
    const { min, max } = REVIEWERS_OF[level];
    const count = Math.min(max, Math.max(min, chosen.length));
    return spreadModels(chosen, count).map((model, i) => ({
      id: `r${i + 1}`,
      name: count === 1 ? "Reviewer" : `Reviewer ${i + 1}`,
      ...GENERAL,
      by: { kind: "model", model },
    }));
  };
  /** Gives an id and, when it has nobody, a model to each reviewer of a list. */
  const seated = (
    before: readonly Reviewer[],
    list: NonNullable<Params<"reviews.edit">["reviewers"]>,
  ): Reviewer[] => {
    const known = new Set(before.map((one) => one.id));
    const taken = list.flatMap((one) => (one.id === undefined ? [] : [one.id]));
    const strange = taken.find((id) => !known.has(id));
    if (strange !== undefined || new Set(taken).size !== taken.length)
      throw new InvalidParams("a reviewer's id must be one of the draft, once");
    let last = Math.max(0, ...[...known].map((id) => Number(id.slice(1))));
    const models = list.some((one) => one.by === undefined)
      ? spreadModels(modelsOf("reviewing"), list.length)
      : [];
    return list.map(({ id, by, ...profile }, i) => ({
      ...profile,
      id: id ?? `r${++last}`,
      by: by ?? { kind: "model", model: models[i] as ReviewModel },
    }));
  };

  // ---- the frozen subject --------------------------------------------------------------------------------------

  const freeze = (
    review: Pick<Review, "subject" | "files" | "reviewers" | "knownCase">,
  ): Promise<Frozen> =>
    freezeSubject(options.freeze, review.subject, review.files, review.reviewers, review.knownCase);
  /** The evidence that is known, and whether the step ends with it or waits for what has to run. */
  const evidenceIn = (review: Review, { evidence, toRun }: Frozen): Review =>
    runsOf(toRun).length > 0
      ? noteEvidence(review, evidence, toRun)
      : addEvidence(
          review,
          withRuns(evidence, toRun, { ...NOTHING_RAN, left: options.again.leftOf(asked(toRun)) }),
        );
  const keep = (id: string, round: number, frozen: Frozen) =>
    frozen.items.map((item) => {
      const text = frozen.texts.get(item.id);
      return text === undefined
        ? item
        : { ...item, file: store.keepText(id, round, item.id, text) };
    });
  const textsOf = (review: Review, round: ReviewRound = currentRound(review)) =>
    new Map(
      round.frozen.flatMap((item) => {
        const text = item.file === undefined ? undefined : store.text(review.id, item.file);
        return text === undefined ? [] : [[item.id, text] as const];
      }),
    );
  /** What is run for the evidence, a path once. */
  const asked = ({ analyses, kept, knownCase }: EvidenceRuns) => ({
    analyses: [...new Set([...analyses, ...(knownCase === undefined ? [] : [knownCase])])],
    kept,
  });
  const runsOf = (toRun: EvidenceRuns): string[] => options.again.analysesOf(asked(toRun));
  /** What a draft would read, kept while nothing of the project changes: a page asks for it often. */
  const previews = new Map<
    string,
    { of: number; before: Promise<NonNullable<ReviewView["before"]>> }
  >();
  const before = (review: Review): Promise<NonNullable<ReviewView["before"]>> => {
    const held = previews.get(review.id);
    const of = options.revision();
    if (held?.of === of) return held.before;
    const made = freeze(review).then(
      ({ items, texts, evidence, toRun }): NonNullable<ReviewView["before"]> => {
        const size = [...texts.values()].reduce((total, text) => total + text.length, 0);
        const problem = notReady(review);
        return {
          ...(problem === undefined ? {} : { problem }),
          ...expectedWork(review, size),
          frozen: items.map(frozenView),
          evidence,
          runs: runsOf(toRun),
        };
      },
      (error: unknown) => {
        previews.delete(review.id);
        if (error instanceof MethodError) return { problem: error.said ?? { text: error.message } };
        throw error;
      },
    );
    previews.set(review.id, { of, before: made });
    return made;
  };

  // ---- the panel at work -----------------------------------------------------------------------------------------

  const usageOf = (result: RunResult): { tokens: number; cost?: number } => ({
    tokens: result.usage?.tokens ?? 0,
    ...(result.usage?.cost === undefined ? {} : { cost: result.usage.cost }),
  });
  const reasonOf = (result: RunResult, who: string): string =>
    result.status !== "failed"
      ? `${who} gave no answer.`
      : result.problems !== undefined
        ? `${who} did not give a valid answer, also when asked again: ${result.problems
            .slice(0, 3)
            .map((one) => `${one.path} ${one.message}`)
            .join("; ")}.`
        : result.reason;

  interface StepWork {
    readonly task: (who: string, briefing: Briefing) => ReviewTask;
    readonly posture: "reviewer" | "judge";
    readonly kind: WorkKind;
    readonly add: (review: Review, one: Contribution<never>) => Review;
  }
  const reviewerOf = (review: Review, id: string) =>
    review.reviewers.find((one) => one.id === id) as Reviewer;
  const withReport = (review: Review, one: Contribution<RefereeReport>): Review => {
    const round = currentRound(review);
    const given = new Set(readBy(round, one.from).map((item) => item.id));
    return addReport(
      review,
      one,
      new Map([...textsOf(review)].filter(([item]) => given.has(item))),
    );
  };
  const WORK: Readonly<Partial<Record<Review["step"], StepWork>>> = {
    reports: {
      task: (who, briefing) => refereeTask(briefing, reviewerOf(briefing.review, who)),
      posture: "reviewer",
      kind: "reviewing",
      add: withReport,
    },
    second_reports: {
      task: (who, briefing) => secondReportTask(briefing, reviewerOf(briefing.review, who)),
      posture: "reviewer",
      kind: "reviewing",
      add: addSecondReport,
    },
    judges: {
      task: (_who, briefing) => judgeTask(briefing),
      posture: "judge",
      kind: "judging",
      add: addJudgments,
    },
  };
  const modelFor = (review: Review, id: string): ReviewModel | undefined => {
    const reviewer = review.reviewers.find((one) => one.id === id);
    if (reviewer !== undefined) return reviewer.by.kind === "model" ? reviewer.by.model : undefined;
    return review.judges.find((one) => one.id === id)?.model;
  };
  /** What models still owe in the present step. */
  const owed = (review: Review) =>
    awaited(review).flatMap((id) => {
      const model = modelFor(review, id);
      return model === undefined ? [] : [{ id, model }];
    });

  /** Step 2: the calculations run again, and what they give goes with the rest of the evidence. */
  const prepare = async (id: string, job: Job): Promise<void> => {
    const over = new AbortController();
    const end = () => over.abort();
    job.runs.add(end);
    if (job.stopped) end();
    const round = currentRound(read(id));
    // A record of before it was kept: what the project gives now.
    const toRun =
      round.toRun ??
      (await freeze(read(id)).then(
        (made) => made.toRun,
        () => NO_RUNS,
      ));
    const ran = await options.again
      .again(asked(toRun), over.signal, MOST_MINUTES * 60_000)
      .catch((error: unknown) => ({
        runs: [],
        left: [],
        reason: safeMessage(error, "The project could not be read."),
      }));
    job.runs.delete(end);
    if (job.stopped) return;
    // What a script prints can have a key: it is not written in the record, nor sent.
    const clean = (text: string) => options.agent.withoutKeys?.(text) ?? text;
    const runs = ran.runs.map((run) => ({
      ...run,
      ...(run.printed === undefined ? {} : { printed: clean(run.printed) }),
      ...(run.error === undefined ? {} : { error: clean(run.error) }),
    }));
    update(id, (now) =>
      addEvidence(
        now,
        withRuns(currentRound(now).evidence, toRun, {
          ...ran,
          runs,
          minutes: MOST_MINUTES,
          frozen: new Map(round.frozen.map((item) => [item.title, item.revision])),
        }),
      ),
    );
  };

  /** Runs what is awaited of models, step after step, until it needs a person or ends. */
  const work = async (id: string, job: Job, models: OpenModels): Promise<void> => {
    const service = delegation(id, models);
    for (;;) {
      if (job.stopped) return;
      const review = read(id);
      const step = WORK[review.step];
      const pending = owed(review);
      if (step === undefined || pending.length === 0) return;
      const briefing: Briefing = { review, texts: textsOf(review) };
      const thinking = thinkingOf(step.kind);
      for (const one of pending) job.since.set(one.id, stamp());
      options.emit({ event: "review.changed", data: { id } });
      await Promise.all(
        pending.map(async (one) => {
          let result: RunResult;
          try {
            const task = step.task(one.id, briefing);
            const { runId } = await launch(service, task, step.posture, one.model, thinking);
            const stop = () => service.stop(runId);
            job.runs.add(stop);
            if (job.stopped) stop();
            result = await service.wait(runId);
            job.runs.delete(stop);
          } catch (error) {
            result = { status: "failed", runId: one.id, reason: (error as Error).message };
          }
          job.since.delete(one.id);
          spent(step.kind, result);
          if (job.stopped) return;
          const from = { from: one.id, at: stamp(), ...usageOf(result) };
          const given = (
            result.status === "completed"
              ? { ...from, state: "done", content: result.report }
              : { ...from, state: "missing", reason: reasonOf(result, "The model") }
          ) as Contribution<never>;
          update(id, (now) => step.add(now, given));
        }),
      );
    }
  };
  /** Starts the calls of the present step, if models owe something. Answers when they can run, not when they end. */
  const advance = async (id: string): Promise<void> => {
    if (closing) return;
    const running = jobs.get(id);
    if (running !== undefined) {
      running.again = true;
      return;
    }
    const preparing = read(id).step === "evidence";
    if (!preparing && owed(read(id)).length === 0) return;
    const job: Job = {
      stopped: false,
      again: false,
      since: new Map(),
      runs: new Set(),
      done: Promise.resolve(),
    };
    jobs.set(id, job);
    const ended = async (): Promise<void> => {
      jobs.delete(id);
      if (job.again && !job.stopped) await advance(id).catch(() => undefined);
      if (!closing && store.read(id) !== undefined)
        options.emit({ event: "review.changed", data: { id } });
    };
    if (preparing) {
      job.done = prepare(id, job)
        .then(() => {
          job.again = true;
        })
        .catch(() => undefined) // It is still at this step, and the page offers to go on.
        .finally(ended);
      return;
    }
    let models: OpenModels;
    try {
      models = await openModels();
    } catch (error) {
      jobs.delete(id);
      throw error;
    }
    job.done = work(id, job, models)
      .catch(() => undefined) // What was written stands; what was not is still awaited, and the page offers to go on.
      .finally(async () => {
        await models.close().catch(() => undefined);
        await ended();
      });
  };
  const stop = async (id: string): Promise<void> => {
    const job = jobs.get(id);
    if (job === undefined) return;
    job.stopped = true;
    for (const end of job.runs) end();
    await job.done;
  };
  /** Before a review moves to a step of models: they must be there, or the step waits with nobody to run it. */
  const needModels = async (review: Review): Promise<void> => {
    const all = [
      ...review.reviewers.flatMap((one) => (one.by.kind === "model" ? [one.by.model] : [])),
      ...review.judges.map((one) => one.model),
    ];
    if (all.length === 0) return;
    const models = await openModels();
    try {
      needConnected(models, all);
    } finally {
      await models.close();
    }
  };

  // ---- what the page reads -----------------------------------------------------------------------------------------

  const frozenView = ({
    id,
    role,
    title,
    revision,
    given,
    reason,
    only,
  }: Frozen["items"][number]): RoundView["frozen"][number] => ({
    id,
    role,
    title,
    revision,
    given,
    ...(reason === undefined ? {} : { reason }),
    ...(only === undefined ? {} : { only }),
  });
  const partsOf = (
    review: Review,
    who: readonly string[],
    given: readonly Contribution<unknown>[],
    present: boolean,
  ): PartView[] =>
    who.map((from): PartView => {
      const one = given.find((candidate) => candidate.from === from);
      const since = present ? jobs.get(review.id)?.since.get(from) : undefined;
      if (one === undefined)
        return since === undefined ? { from, state: "waiting" } : { from, state: "reading", since };
      return {
        from,
        state: one.state,
        at: one.at,
        ...(one.state === "missing" ? { reason: one.reason } : {}),
        ...(one.tokens === undefined ? {} : { tokens: one.tokens }),
        ...(one.cost === undefined ? {} : { cost: one.cost }),
      };
    });
  const roundView = (review: Review, round: ReviewRound, last: boolean): RoundView => {
    const reading = last && review.step === "reports";
    const step = last ? review.step : "finished";
    const everyone = review.reviewers.map((one) => one.id);
    const wrote = reported(review).map((one) => one.id);
    const began = (list: readonly unknown[], own: Review["step"]) =>
      list.length > 0 || step === own;
    return {
      number: round.number,
      startedAt: round.startedAt,
      frozen: round.frozen.map(frozenView),
      evidence: round.evidence,
      reports: round.number === 1 ? partsOf(review, everyone, round.reports, reading) : [],
      concerns: reading ? [] : round.concerns,
      answers: round.answers,
      secondReports: began(round.secondReports, "second_reports")
        ? partsOf(review, wrote, round.secondReports, step === "second_reports")
        : [],
      judgments: began(round.judgments, "judges")
        ? partsOf(
            review,
            review.judges.map((one) => one.id),
            round.judgments,
            step === "judges",
          )
        : [],
      ...(round.changes === undefined ? {} : { changes: round.changes }),
      ...(round.answersSent === undefined ? {} : { answersSentAt: round.answersSent.at }),
      ...(round.finishedAt === undefined ? {} : { finishedAt: round.finishedAt }),
    };
  };
  const usedBy = (review: Review): ReviewView["used"] => {
    const all: Usage[] = [
      ...review.rounds.flatMap((round): Usage[] => [
        ...round.reports,
        ...round.secondReports,
        ...round.judgments,
      ]),
      ...(review.assistance === undefined ? [] : [review.assistance]),
    ];
    const costs = all.flatMap((one) => (one.cost === undefined ? [] : [one.cost]));
    return {
      tokens: all.reduce((total, one) => total + (one.tokens ?? 0), 0),
      ...(costs.length === 0 ? {} : { cost: costs.reduce((total, one) => total + one, 0) }),
    };
  };
  const resumable = (review: Review): ReviewView["resumable"] | undefined =>
    jobs.has(review.id)
      ? undefined
      : review.step === "evidence" || owed(review).length > 0
        ? "interrupted"
        : askAgain(review) === undefined
          ? undefined
          : "missing";
  const outcomeOf = (review: Review): NonNullable<ReviewView["outcome"]> => {
    const { open, settled, ...rest } = composeOutcome(review);
    const flat = ({ status: { heldBy, said, withdrawn }, ...one }: (typeof open)[number]) => ({
      ...one,
      heldBy,
      said,
      withdrawn,
    });
    return { ...rest, open: open.map(flat), settled: settled.map(flat) };
  };
  const view = async (review: Review): Promise<ReviewView> => {
    const again = resumable(review);
    const first = review.rounds[0];
    const finished = review.step === "finished";
    const no = finished ? notRevisable(review) : undefined;
    return {
      id: review.id,
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
      level: review.level,
      step: review.step,
      subject: review.subject,
      files: review.files,
      reviewers: review.reviewers,
      judges: review.judges,
      participation: participation(review),
      rounds: review.rounds.map((round, i) =>
        roundView(review, round, i === review.rounds.length - 1),
      ),
      running: jobs.has(review.id),
      ...(review.knownCase === undefined ? {} : { knownCase: review.knownCase }),
      used: usedBy(review),
      ...(review.step === "draft" ? { before: await before(review) } : {}),
      ...(again === undefined ? {} : { resumable: again }),
      ...(first === undefined || review.step === "reports" || review.step === "evidence"
        ? {}
        : {
            reports: first.reports.flatMap((one) =>
              one.state === "done" ? [{ from: one.from, content: one.content }] : [],
            ),
          }),
      ...(finished ? { outcome: outcomeOf(review) } : {}),
      ...(finished
        ? { revision: { allowed: no === undefined, ...(no === undefined ? {} : { reason: no }) } }
        : {}),
      ...(review.recorded === undefined
        ? {}
        : { recorded: { at: review.recorded.at, checks: review.recorded.checks } }),
    };
  };
  const get = (id: string) => view(read(id));

  /** What changed between two rounds, as a person would read it: the panel sees this besides the new version. */
  const changesOf = (review: Review, frozen: Frozen): string => {
    const old = currentRound(review);
    const texts = textsOf(review);
    const name = (item: { role: string; title: string }) => `${item.role} ${item.title}`;
    const was = new Map(old.frozen.filter((item) => !item.only).map((item) => [name(item), item]));
    const lines: string[] = [];
    for (const item of frozen.items) {
      if (item.only) continue;
      const past = was.get(name(item));
      was.delete(name(item));
      if (past === undefined) lines.push(`Added: ${name(item)}`);
      else if (past.revision !== item.revision)
        lines.push(
          `Changed: ${name(item)}`,
          ...lineDiff(texts.get(past.id) ?? "", frozen.texts.get(item.id) ?? "", {
            maxLines: MAX_CHANGE_LINES,
          }),
        );
    }
    for (const gone of was.keys()) lines.push(`Removed: ${gone}`);
    return lines.join("\n");
  };

  /** A person who sits on the panel hands in their part of the present step. */
  const seat = (review: Review, id: string): Reviewer => {
    const reviewer = review.reviewers.find((one) => one.id === id);
    if (reviewer?.by.kind !== "person")
      throw new InvalidParams("this reviewer is not a person of the panel");
    return reviewer;
  };
  const refuseProblems = (problems: readonly { path: string; message: string }[]): void => {
    if (problems.length > 0)
      throw new InvalidParams(problems.map((one) => `${one.path} ${one.message}`).join("; "));
  };
  const moved = async (id: string): Promise<ReviewView> => {
    await advance(id);
    return get(id);
  };

  return {
    /** Where a review is, for who only wants to know whether it still works. */
    stepOf(id: string): "under-way" | "finished" | "other" | undefined {
      const step = store.read(id)?.step;
      if (step === undefined || step === "finished") return step;
      return ["evidence", "reports", "second_reports", "judges"].includes(step)
        ? "under-way"
        : "other";
    },
    list({ subject }: Params<"reviews.list">): Methods["reviews.list"]["result"] {
      const { reviews, unreadable } = store.list();
      return {
        unreadable,
        reviews: reviews
          .filter(
            (one) =>
              subject === undefined ||
              (one.subject.kind === subject.kind && one.subject.id === subject.id),
          )
          .map((one) => ({
            id: one.id,
            subject: one.subject,
            level: one.level,
            step: one.step,
            createdAt: one.createdAt,
            updatedAt: one.updatedAt,
            running: jobs.has(one.id),
            rounds: one.rounds.length,
            ...(one.step === "finished" ? { open: openConcerns(currentRound(one)).length } : {}),
            ...(one.step === "answers" ? { toAnswer: unanswered(currentRound(one)) } : {}),
          })),
      };
    },
    get: ({ id }: Params<"reviews.get">) => get(id),
    text({ id, item, round }: Params<"reviews.text">): Methods["reviews.text"]["result"] {
      const review = read(id);
      const found = (
        round === undefined
          ? review.rounds.at(-1)
          : review.rounds.find((one) => one.number === round)
      )?.frozen.find((one) => one.id === item);
      const text = found?.file === undefined ? undefined : store.text(id, found.file);
      if (found === undefined || text === undefined)
        throw refusal("not_found", "nothing of this was given to read");
      return { title: found.title, text };
    },

    create: ({ subject, level, files = [] }: Params<"reviews.create">) =>
      domainAsync(async () => {
        const reviewers = generalReviewers(level);
        const judges = judgesFor(level);
        const { title } = await freeze({ subject: subject as ReviewSubject, files, reviewers });
        const review = store.create((id) =>
          createReview({
            id,
            by: personActorId(),
            now: stamp(),
            level,
            subject: { ...subject, title },
            files,
            reviewers,
            judges,
          }),
        );
        options.emit({ event: "review.changed", data: { id: review.id } });
        return view(review);
      }),

    propose: ({ id }: Params<"reviews.propose">) =>
      domainAsync(async () => {
        const review = read(id);
        if (review.step !== "draft")
          throw refusal("rejected", "The review has started: its panel is chosen.");
        const { items, texts } = await freeze(review);
        const subject = items
          .flatMap((item) => (item.role === "subject" ? [texts.get(item.id) ?? ""] : []))
          .join("\n\n")
          .slice(0, PROPOSAL_CHARS);
        const project = readProject(options.projectDir)?.project;
        const { specialities } = await assist<PanelProposal>(
          id,
          panelProposalTask({
            project: {
              title: project?.title ?? "",
              ...(project?.field === undefined ? {} : { field: project.field }),
              ...(project?.description === undefined ? {} : { description: project.description }),
            },
            subject,
            library: options.library(MAX_LIBRARY),
          }),
        );
        return view(
          update(id, (now) => {
            // The person chose another level while the model was asked: what they chose stays.
            if (now.level !== review.level) return now;
            const people = now.reviewers.filter((one) => one.by.kind === "person");
            const room = REVIEWERS_OF.panel.max - people.length;
            return editReview(now, {
              level: "panel",
              judges: now.judges.length === JUDGES ? now.judges : judgesFor("panel"),
              reviewers: [
                ...people,
                ...seated(
                  now.reviewers,
                  specialities.slice(0, room).map((one) => ({ ...one, reads: [...one.reads] })),
                ),
              ],
            });
          }),
        );
      }),

    edit: ({ id, level, files, knownCase, reviewers, judges }: Params<"reviews.edit">) =>
      domainAsync(async () => {
        const review = update(id, (now) => {
          const next = level ?? now.level;
          const changed = next !== now.level;
          return editReview(now, {
            level: next,
            ...(files === undefined ? {} : { files }),
            ...(knownCase === undefined ? {} : { knownCase }),
            ...(reviewers !== undefined
              ? { reviewers: seated(now.reviewers, reviewers) }
              : changed
                ? { reviewers: generalReviewers(next) }
                : {}),
            ...(judges !== undefined
              ? { judges: judges.map((model, i) => ({ id: `j${i + 1}`, model })) }
              : changed
                ? { judges: judgesFor(next) }
                : {}),
          });
        });
        return view(review);
      }),

    discard({ id }: Params<"reviews.discard">): Record<string, never> {
      if (read(id).step !== "draft") throw refusal("rejected", "A review that started is kept.");
      previews.delete(id);
      store.remove(id);
      options.emit({ event: "review.changed", data: { id } });
      return {};
    },

    start: ({ id }: Params<"reviews.start">) =>
      domainAsync(async () => {
        const review = read(id);
        if (review.step !== "draft") throw refusal("rejected", "The review has already started.");
        const problem = notReady(review);
        if (problem !== undefined) throw cannotYet(problem);
        await needModels(review);
        const frozen = await freeze(review);
        // A key typed in a script is not sent to anybody: said here, not once for each reviewer.
        for (const text of frozen.texts.values()) options.agent.guardPrompt?.(text);
        const items = keep(id, 1, frozen);
        update(id, (now) =>
          evidenceIn(
            startReview(now, { by: personActorId(), now: stamp(), frozen: items }),
            frozen,
          ),
        );
        previews.delete(id);
        return moved(id);
      }),

    cancel: ({ id }: Params<"reviews.cancel">) =>
      domainAsync(async () => {
        // Written first: a part that ends while the others stop finds a review that takes nothing more.
        update(id, cancelReview);
        await stop(id);
        return get(id);
      }),

    resume: ({ id }: Params<"reviews.resume">) =>
      domainAsync(async () => {
        const review = read(id);
        const what = resumable(review);
        if (what === undefined)
          throw jobs.has(id)
            ? refusal("rejected", "The review is running.")
            : refusal("rejected", "Nothing is missing from this review.");
        await needModels(review);
        if (what === "missing") update(id, (now) => askAgain(now) ?? now);
        return moved(id);
      }),

    report: ({ id, reviewer, report }: Params<"reviews.report">) =>
      domainAsync(async () => {
        seat(read(id), reviewer);
        refuseProblems(validateRefereeReport(report));
        update(id, (now) =>
          withReport(now, { from: reviewer, at: stamp(), state: "done", content: report }),
        );
        return get(id);
      }),

    secondReport: ({ id, reviewer, report }: Params<"reviews.secondReport">) =>
      domainAsync(async () => {
        const review = read(id);
        seat(review, reviewer);
        if (review.step === "second_reports")
          refuseProblems(
            validateSecondReport(
              report,
              majorConcerns(currentRound(review)).map((one) => ({
                id: one.id,
                own: one.raisedBy === reviewer,
              })),
            ),
          );
        update(id, (now) =>
          addSecondReport(now, {
            from: reviewer,
            at: stamp(),
            state: "done",
            content: report as SecondReport,
          }),
        );
        return moved(id);
      }),

    skip: ({ id, reviewer }: Params<"reviews.skip">) =>
      domainAsync(async () => {
        seat(read(id), reviewer);
        const one: Contribution<never> = {
          from: reviewer,
          at: stamp(),
          state: "missing",
          reason: "It was not handed in.",
        };
        update(id, (now) =>
          now.step === "second_reports" ? addSecondReport(now, one) : withReport(now, one),
        );
        return moved(id);
      }),

    saveAnswers: ({ id, answers }: Params<"reviews.answers.save">) =>
      view(update(id, (now) => saveAnswers(now, answers))),

    draftAnswer: ({ id, concern, also = [] }: Params<"reviews.answers.draft">) =>
      domainAsync(async () => {
        const review = read(id);
        const major = review.step === "answers" ? majorConcerns(currentRound(review)) : [];
        const found = [concern, ...also].flatMap(
          (wanted) => major.find((one) => one.id === wanted) ?? [],
        );
        if (found.length !== also.length + 1)
          throw refusal("not_found", "no major concern to answer with this id");
        const { answer } = await assist<{ answer: string }>(
          id,
          answerDraftTask({ review, texts: textsOf(review) }, found),
        );
        return { text: answer };
      }),

    sendAnswers: ({ id, answers }: Params<"reviews.answers.send">) =>
      domainAsync(async () => {
        const review = read(id);
        if (review.step === "answers") await needModels(review);
        update(id, (now) => sendAnswers(now, { by: personActorId(), now: stamp(), answers }));
        return moved(id);
      }),

    revise: ({ id }: Params<"reviews.revise">) =>
      domainAsync(async () => {
        const review = read(id);
        const no = notRevisable(review);
        if (no !== undefined) throw cannotYet(no);
        const frozen = await freeze(review);
        const changes = changesOf(review, frozen);
        const input = { by: personActorId(), now: stamp(), changes };
        // Asked first without the texts: a refusal must leave nothing written.
        try {
          reviseReview(review, { ...input, frozen: frozen.items });
        } catch (error) {
          throw saidRefusal(error);
        }
        const items = keep(id, review.rounds.length + 1, frozen);
        update(id, (now) => evidenceIn(reviseReview(now, { ...input, frozen: items }), frozen));
        return moved(id);
      }),

    record: ({ id }: Params<"reviews.record">) =>
      domainAsync(async () => {
        const review = read(id);
        if (review.recorded !== undefined)
          throw refusal("rejected", "The review is already in the ledger.");
        let checks: ReturnType<typeof reviewChecks>;
        try {
          checks = reviewChecks(review);
        } catch (error) {
          throw saidRefusal(error);
        }
        const subject = checks[0]?.subject;
        for (const { id: library, root } of options.freeze.ledgers()) {
          const book = await ClaimBook.open(root);
          if (subject === undefined || book?.revisionOf("claim", subject.id) === undefined)
            continue;
          if (!options.writable(library))
            throw refusal("read_only_library", "The claim's library is read-only.");
          const { status, problems } = await recordChecks(
            { workspace: options.projectDir, ledgerRoot: root, checks },
            { ui: { hasUI: true, confirm: async () => true }, now: options.now },
          );
          if (status !== "recorded")
            throw refusal("rejected", "The ledger refused the checks: {problems}", {
              problems: problems.join("; "),
            });
          return view(
            update(id, (now) => ({
              ...now,
              recorded: { at: stamp(), by: personActorId(), checks: checks.map((one) => one.id) },
            })),
          );
        }
        throw refusal("not_found", "The claim is not in a ledger of the project now.");
      }),

    async close(): Promise<void> {
      closing = true;
      await Promise.all([...jobs.keys()].map(stop));
    },
  };
}
