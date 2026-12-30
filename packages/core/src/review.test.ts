import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validateCheck } from "./checks.js";
import {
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
  editReview,
  expectedWork,
  type FrozenItem,
  type Judge,
  notReady,
  participation,
  type Review,
  type Reviewer,
  type ReviewLevel,
  ReviewRefusal,
  type ReviewRound,
  readBy,
  reviewChecks,
  reviseReview,
  saveAnswers,
  sendAnswers,
  spreadModels,
  startReview,
  toldTo,
} from "./review.js";
import {
  type Position,
  type RaisedConcern,
  REFEREE_REPORT_SCHEMA,
  type RefereeReport,
  type Stance,
  validateJudgeAnswer,
  validatePanelProposal,
  validateRefereeReport,
  validateSecondReport,
  withoutExtras,
} from "./review-reports.js";

const NOW = "2026-12-23T10:00:00.000Z";
const ME = "human:ana";
const model = (family: string, id = `${family}-1`) => ({ provider: "p", id, family });
const reviewer = (id: string, family: string): Reviewer => ({
  id,
  name: `Speciality ${id}`,
  knows: "Something",
  asks: ["Why?"],
  reads: [],
  by: { kind: "model", model: model(family) },
});
const judges: readonly Judge[] = ["j1", "j2", "j3"].map((id) => ({ id, model: model("claude") }));
const REVISION = `sha256:${"a".repeat(64)}`;
const frozen = (revision = REVISION): readonly FrozenItem[] => [
  {
    id: "i1",
    role: "subject",
    title: "C-004",
    revision,
    file: "i1.txt",
    given: "whole",
    entity: { kind: "claim", id: "C-004", revision },
  },
];
const TEXTS = new Map([["i1", "fatigue life exceeds the baseline by 30 %"]]);

const concern = (title: string, weight: "major" | "minor" = "major"): RaisedConcern => ({
  weight,
  title,
  pointsAt: { kind: "number", text: "30 %" },
  why: "It could be small.",
  settles: "An interval.",
});
const report = (
  concerns: readonly RaisedConcern[],
  holds: "yes" | "no" = "yes",
): RefereeReport => ({
  claimed: "A longer life.",
  design: { holds, text: "One lot." },
  analysis: { holds: "yes", text: "The fit is sound." },
  otherExplanations: "The resin.",
  missing: "An interval.",
  needed: "Add it.",
  concerns,
  cannotJudge: ["Other laminates"],
});
const gave = <T>(from: string, content: T): Contribution<T> => ({
  from,
  at: NOW,
  state: "done",
  content,
});
const missing = (from: string): Contribution<never> => ({
  from,
  at: NOW,
  state: "missing",
  reason: "The model did not answer.",
});
const says = (from: string, stances: Record<string, Stance>) =>
  gave(from, {
    decisions: Object.entries(stances).map(([id, stance]) => ({
      concern: id,
      stance,
      reason: `${stance} because`,
    })),
  });
const judged = (from: string, position: Position, ...concerns: string[]) =>
  gave(from, { judgments: concerns.map((id) => ({ concern: id, position, reason: "Evidence" })) });

const draft = (level: ReviewLevel = "panel", count = 3): Review =>
  createReview({
    id: "R-0001",
    by: ME,
    now: NOW,
    level,
    subject: { kind: "claim", id: "C-004", title: "Fatigue life" },
    reviewers: ["r1", "r2", "r3", "r4", "r5", "r6"]
      .slice(0, count)
      .map((id, i) => reviewer(id, i === 1 ? "qwen" : "claude")),
    judges: level === "panel" ? judges : [],
  });
const started = (review = draft()) => startReview(review, { by: ME, now: NOW, frozen: frozen() });
const reading = (review = draft()) => addEvidence(started(review), []);
/** Three reports: r1 raises two major concerns and r2 a minor one. */
const answering = () => {
  let review = reading();
  review = addReport(review, gave("r1", report([concern("No interval"), concern("Resin")])), TEXTS);
  review = addReport(review, gave("r2", report([concern("Units", "minor")])), TEXTS);
  return addReport(review, gave("r3", report([])), TEXTS);
};
const send = (review: Review, accepted: string[] = []) =>
  sendAnswers(review, {
    by: ME,
    now: NOW,
    answers: [
      { concern: "r1-1", text: "Added." },
      {
        concern: "r1-2",
        text: "One lot.",
        ...(accepted.includes("r1-2") ? { accepted: true } : {}),
      },
    ],
  });
const all = (first: Stance, second: Stance) => ({ "r1-1": first, "r1-2": second });
/** Everything until the judges: r1-1 is settled and r1 still holds r1-2. */
const judging = () => {
  let review = send(answering());
  review = addSecondReport(review, says("r1", all("changed_my_mind", "not_resolved")));
  review = addSecondReport(review, says("r2", all("resolved", "resolved")));
  return addSecondReport(review, says("r3", all("resolved", "resolved")));
};
const finished = () => {
  let review = judging();
  review = addJudgments(review, judged("j1", "concern_stands", "r1-2"));
  review = addJudgments(review, judged("j2", "cannot_be_settled", "r1-2"));
  return addJudgments(review, judged("j3", "answer_supported", "r1-2"));
};
const refused = (action: () => unknown, words: RegExp) =>
  assert.throws(action, (error) => error instanceof ReviewRefusal && words.test(error.message));

describe("the six steps of a panel (ADR-0079)", () => {
  it("goes from the frozen subject to the outcome, and keeps every first report", () => {
    const review = finished();
    assert.equal(review.step, "finished");
    const round = currentRound(review);
    assert.equal(round.reports.length, 3);
    assert.equal(round.finishedAt, NOW);
    const outcome = composeOutcome(review);
    assert.deepEqual(
      outcome.open.map((one) => [one.id, one.status.heldBy, one.judgments.map((j) => j.position)]),
      [["r1-2", ["r1"], ["concern_stands", "cannot_be_settled", "answer_supported"]]],
      "one reviewer keeps a concern open, whatever the others and the judges say",
    );
    assert.deepEqual(
      outcome.settled.map((one) => [one.id, one.status.withdrawn, one.answer?.text]),
      [["r1-1", true, "Added."]],
    );
    assert.deepEqual(
      outcome.minor.map((one) => one.title),
      ["Units"],
    );
    assert.deepEqual(outcome.agreed, [
      { question: "design", holds: "yes" },
      { question: "analysis", holds: "yes" },
    ]);
    assert.equal(outcome.notJudged.length, 3);
    assert.doesNotMatch(JSON.stringify(outcome), /score|verdict|verified|"accept"|"reject"|votes/i);
  });

  it("starts only as its level says, and only when a person starts it", () => {
    refused(() => startReview(draft(), { by: "agent:x", now: NOW, frozen: frozen() }), /person/);
    refused(() => started(draft("panel", 2)), /from 3 to 5/);
    refused(() => started(draft("panel", 6)), /from 3 to 5/);
    refused(() => started(draft("review", 1)), /from 2 to 5/);
    refused(() => started(draft("second_look", 2)), /one reviewer/);
    refused(() => started({ ...draft(), judges: [] }), /3 judges/);
    refused(() => startReview(draft(), { by: ME, now: NOW, frozen: [] }), /nothing to read/);
    refused(() => started(started()), /already started/);
    const [one] = draft().reviewers;
    const same = { ...draft(), reviewers: [one, one, one] as Reviewer[] };
    assert.match(notReady(same)?.text ?? "", /same name/);
    assert.match(
      notReady({ ...draft(), reviewers: draft().reviewers.map((r) => ({ ...r, name: " " })) })
        ?.text ?? "",
      /no name/,
    );
  });

  it("lets nobody change who takes part once it has started", () => {
    assert.equal(editReview(draft(), { level: "review" }).level, "review");
    refused(() => editReview(started(), { level: "review" }), /has started/);
  });

  it("refuses each step out of its order", () => {
    const early = started();
    refused(() => addReport(early, gave("r1", report([]))), /closed/);
    refused(() => sendAnswers(early, { by: ME, now: NOW, answers: [] }), /after the reports/);
    refused(() => addEvidence(reading(), []), /already been prepared/);
    refused(() => addSecondReport(answering(), says("r1", {})), /after the author's answers/);
    refused(
      () => addJudgments(answering(), judged("j1", "concern_stands", "r1-1")),
      /second reports/,
    );
    refused(
      () => addJudgments(send(answering()), judged("j1", "concern_stands", "r1-1")),
      /second reports/,
    );
    refused(() => addReport(answering(), gave("r1", report([]))), /closed/);
  });

  it("takes one report from each reviewer and none from a stranger, and never a second version", () => {
    const review = addReport(reading(), gave("r1", report([])), TEXTS);
    refused(() => addReport(review, gave("r1", report([concern("Later")]))), /kept as it was/);
    refused(() => addReport(review, gave("r9", report([]))), /expected/);
    assert.deepEqual(awaited(review), ["r2", "r3"]);
  });

  it("sends the answers only when the person sends them, and only for what was raised", () => {
    const review = answering();
    assert.equal(review.step, "answers");
    refused(() => sendAnswers(review, { by: "agent:x", now: NOW, answers: [] }), /Only the person/);
    refused(() => saveAnswers(review, [{ concern: "r2-1", text: "A minor one" }]), /not raised/);
    const twice = [
      { concern: "r1-1", text: "a" },
      { concern: "r1-1", text: "b" },
    ];
    refused(() => saveAnswers(review, twice), /two answers/);
    const saved = saveAnswers(review, [{ concern: "r1-1", text: "Written so far" }]);
    assert.equal(saved.step, "answers");
    assert.equal(currentRound(saved).answersSent, undefined);
    assert.deepEqual(currentRound(send(review)).answersSent, { by: ME, at: NOW });
  });

  it("asks no judge when nothing is disputed: all settled, or accepted by the author", () => {
    const settle = (review: Review, second: Stance) =>
      ["r1", "r2", "r3"].reduce(
        (next, id) => addSecondReport(next, says(id, all("resolved", second))),
        review,
      );
    assert.equal(settle(send(answering()), "resolved").step, "finished");
    const accepted = settle(send(answering(), ["r1-2"]), "not_resolved");
    assert.equal(accepted.step, "finished");
    assert.deepEqual(
      composeOutcome(accepted).open.map((one) => one.id),
      ["r1-2"],
      "accepted as a limitation, it stays open and in view",
    );
  });

  it("keeps open what another reviewer holds, and what its reviewer never answered on", () => {
    let review = send(answering());
    review = addSecondReport(review, missing("r1"));
    review = addSecondReport(review, says("r2", all("resolved", "not_resolved")));
    review = addSecondReport(review, says("r3", all("resolved", "resolved")));
    assert.equal(review.step, "judges");
    const { open } = composeOutcome(review);
    assert.deepEqual(
      open.map((one) => [one.id, one.status.heldBy]),
      [
        ["r1-1", ["r1"]],
        ["r1-2", ["r1", "r2"]],
      ],
    );
    assert.deepEqual(
      composeOutcome(review).missing.map((one) => [one.from, one.what]),
      [["r1", "second_report"]],
    );
  });

  it("ends without answers when nobody has a major concern, and at once below a panel", () => {
    const quiet = ["r1", "r2", "r3"].reduce(
      (next, id) => addReport(next, gave(id, report([concern("Units", "minor")]))),
      reading(),
    );
    assert.equal(quiet.step, "finished");
    const two = ["r1", "r2"].reduce(
      (next, id) => addReport(next, gave(id, report([concern("Interval")]))),
      reading(draft("review", 2)),
    );
    assert.equal(two.step, "finished");
    const look = addReport(reading(draft("second_look", 1)), gave("r1", report([])));
    assert.equal(look.step, "finished");
    assert.match(participation(look).words, /one opinion/);
  });

  it("keeps a concern that points at nothing in the subject, marked as not found", () => {
    const lost = { ...concern("Lost"), pointsAt: { kind: "passage" as const, text: "not there" } };
    const review = addReport(reading(), gave("r1", report([concern("Here"), lost])), TEXTS);
    assert.deepEqual(
      currentRound(review).concerns.map((one) => [one.title, one.foundIn]),
      [
        ["Here", "i1"],
        ["Lost", undefined],
      ],
    );
  });
});

describe("what is missing", () => {
  it("goes on without a reviewer who failed, who then writes no second report", () => {
    let review = addReport(reading(), missing("r3"));
    review = addReport(review, gave("r1", report([concern("No interval")])));
    review = addReport(review, gave("r2", report([])));
    assert.equal(review.step, "answers");
    const sent = sendAnswers(review, { by: ME, now: NOW, answers: [] });
    assert.deepEqual(awaited(sent), ["r1", "r2"]);
  });

  it("does not go on with fewer than two reports, and asks again only for the missing ones", () => {
    let review = addReport(reading(), missing("r1"));
    review = addReport(review, missing("r2"));
    review = addReport(review, gave("r3", report([])));
    assert.equal(review.step, "reports");
    assert.deepEqual(awaited(review), []);
    const again = askAgain(review) as Review;
    assert.deepEqual(awaited(again), ["r1", "r2"]);
    assert.equal(currentRound(again).reports.length, 1);
  });

  it("asks again for a missing report until the answers are sent, and for a missing judge at the end", () => {
    let review = addReport(reading(), missing("r3"));
    review = addReport(review, gave("r1", report([concern("A"), concern("B")])));
    review = addReport(review, gave("r2", report([])));
    assert.deepEqual(awaited(askAgain(review) as Review), ["r3"]);
    assert.equal(askAgain(send(review)), undefined);
    let late = judging();
    late = addJudgments(late, missing("j1"));
    late = addJudgments(late, judged("j2", "concern_stands", "r1-2"));
    late = addJudgments(late, judged("j3", "concern_stands", "r1-2"));
    assert.equal(late.step, "finished");
    const again = askAgain(late) as Review;
    assert.equal(again.step, "judges");
    assert.deepEqual(awaited(again), ["j1"]);
    assert.equal(askAgain(finished()), undefined);
  });

  it("is stopped while it runs, never before nor after", () => {
    assert.equal(cancelReview(reading()).step, "cancelled");
    refused(() => cancelReview(draft()), /not started/);
    refused(() => cancelReview(finished()), /ended/);
  });
});

describe("a round after a revision", () => {
  const revision = (n: number) => `sha256:${String(n).repeat(64)}`;
  const again = (review: Review, n: number, by = ME) =>
    reviseReview(review, { by, now: NOW, frozen: frozen(revision(n)), changes: "+ one lot" });
  const close = (review: Review, stance: Stance) => {
    let next = sendAnswers(addEvidence(review, []), { by: ME, now: NOW, answers: [] });
    for (const id of ["r1", "r2", "r3"]) next = addSecondReport(next, says(id, { "r1-2": stance }));
    for (const id of stance === "resolved" ? [] : ["j1", "j2", "j3"])
      next = addJudgments(next, judged(id, "concern_stands", "r1-2"));
    return next;
  };

  it("covers only the open concerns, asks for no new report, and closes what is settled", () => {
    const second = again(finished(), 1);
    assert.equal(second.step, "evidence");
    assert.deepEqual(
      currentRound(second).concerns.map((one) => one.id),
      ["r1-2"],
    );
    assert.equal(addEvidence(second, []).step, "answers");
    const done = close(second, "resolved");
    assert.equal(done.step, "finished");
    const outcome = composeOutcome(done);
    assert.equal(outcome.open.length, 0);
    assert.deepEqual(
      outcome.settled.map((one) => [one.id, one.round]),
      [
        ["r1-1", 1],
        ["r1-2", 2],
      ],
    );
  });

  it("happens twice at most", () => {
    const third = close(again(close(again(finished(), 1), "not_resolved"), 2), "not_resolved");
    assert.equal(third.rounds.length, 3);
    refused(() => again(third, 3), /2 times/);
  });

  it("is asked for by a person, when something is open and something changed", () => {
    refused(() => again(finished(), 1, "agent:x"), /person/);
    refused(
      () => reviseReview(finished(), { by: ME, now: NOW, frozen: frozen(), changes: "" }),
      /Nothing has changed/,
    );
    refused(() => again(answering(), 1), /round has finished/);
    refused(() => again(close(again(finished(), 1), "resolved"), 2), /No concern is open/);
  });
});

describe("who takes part", () => {
  it("spreads the person's models over the families, in their order", () => {
    const models = [model("claude", "a"), model("claude", "b"), model("qwen", "c")];
    assert.deepEqual(
      spreadModels(models, 5).map((one) => one.id),
      ["a", "c", "b", "c", "a"],
    );
    assert.deepEqual(
      spreadModels([model("claude", "a")], 2).map((one) => one.id),
      ["a", "a"],
    );
    assert.deepEqual(spreadModels([], 3), []);
  });

  it("says in words that specialities of one family are not several experts", () => {
    const some = participation(draft());
    assert.equal(some.families, 2);
    assert.deepEqual(some.shared, [
      { family: "claude", reviewers: ["Speciality r1", "Speciality r3"] },
    ]);
    assert.match(some.words, /3 reviewers played by 2 models of 2 families/);
    assert.match(some.words, /not 2 experts/);
    const [one, , three] = draft().reviewers as [Reviewer, Reviewer, Reviewer];
    const person: Reviewer = { ...three, by: { kind: "person", name: "Tomás" } };
    const mixed = participation({
      level: "panel",
      reviewers: [one, { ...one, name: "x" }, person],
    });
    assert.equal(mixed.people, 1);
    assert.match(mixed.words, /of one family/);
    assert.match(mixed.words, /1 person also reviews it/);
  });

  it("says before it starts how many calls and tokens it can take", () => {
    const work = expectedWork(draft(), 40_000);
    assert.deepEqual(work.calls, { least: 3, most: 9 });
    assert.ok(work.tokens.least > 30_000 && work.tokens.most > 2 * work.tokens.least);
    assert.deepEqual(expectedWork(draft("review", 2), 4000).calls, { least: 2, most: 2 });
  });
});

describe("the checks of a review", () => {
  it("are one for each opinion, none that sums them up, and end with what is open", () => {
    const checks = reviewChecks(finished());
    for (const check of checks) assert.deepEqual(validateCheck(check), []);
    assert.deepEqual(
      checks.map((one) => [one.procedure.id, one.outcome]),
      [
        ["review-report", "pass"],
        ["review-report", "pass"],
        ["review-judgment", "pass"],
        ["review-report", "inconclusive"],
        ["review-judgment", "inconclusive"],
        ["review-concern", "fail"],
        ["review-judgment", "fail"],
      ],
    );
    assert.equal(checks[0]?.performedBy.exposure, "blind");
    assert.equal(checks.at(-1)?.performedBy.exposure, "exposed");
    assert.equal(new Set(checks.map((one) => one.id)).size, checks.length);
    assert.doesNotMatch(JSON.stringify(checks), /verified/i);
  });

  it("exist only for a finished review of a claim", () => {
    refused(() => reviewChecks(answering()), /finished/);
    const file = finished();
    const [round] = file.rounds;
    const bare = frozen().map(({ entity: _entity, ...item }) => item);
    const other = { ...file, rounds: [{ ...round, frozen: bare }] } as Review;
    refused(() => reviewChecks(other), /Only the review of a claim/);
  });
});

describe("what the parts hand back", () => {
  const good = report([concern("No interval")]);

  it("a report needs every section and has no room for a score", () => {
    assert.deepEqual(validateRefereeReport(good), []);
    const { needed: _needed, ...short } = good;
    assert.match(JSON.stringify(validateRefereeReport(short)), /needed/);
    assert.match(JSON.stringify(validateRefereeReport({ ...good, score: 7 })), /not part/);
    assert.notDeepEqual(validateRefereeReport("fine"), []);
    assert.notDeepEqual(validateRefereeReport({ ...good, claimed: " " }), []);
    const many = (length: number) => report(Array.from({ length }, (_, i) => concern(`c${i}`)));
    assert.deepEqual(
      validateRefereeReport(many(7)),
      [],
      "one major concern too many loses nothing",
    );
    assert.match(JSON.stringify(validateRefereeReport(many(13))), /at most 12/);
  });

  it("what a model adds of its own is left out, and the report is kept", () => {
    const added = {
      ...good,
      score: 7,
      design: { ...good.design, holds_note: "a note" },
      concerns: good.concerns.map((one) => ({ ...one, extra: null })),
    };
    assert.deepEqual(withoutExtras(added, REFEREE_REPORT_SCHEMA), good);
    assert.equal(withoutExtras("fine", REFEREE_REPORT_SCHEMA), "fine");
  });

  it("a second report decides once on each concern, and withdraws only its own", () => {
    const asked = [
      { id: "r1-1", own: true },
      { id: "r2-1", own: false },
    ];
    const answer = (stances: [string, Stance][]) => ({
      decisions: stances.map(([id, stance]) => ({ concern: id, stance, reason: "x" })),
    });
    const problems = (stances: [string, Stance][]) =>
      JSON.stringify(validateSecondReport(answer(stances), asked));
    const ok: [string, Stance][] = [
      ["r1-1", "changed_my_mind"],
      ["r2-1", "resolved"],
    ];
    assert.equal(problems(ok), "[]");
    assert.match(problems([["r1-1", "resolved"]]), /r2-1/);
    assert.match(problems([...ok, ["r1-1", "resolved"]]), /exactly one/);
    assert.match(problems([...ok, ["r7-1", "resolved"]]), /not one of/);
    assert.match(
      problems([
        ["r1-1", "resolved"],
        ["r2-1", "changed_my_mind"],
      ]),
      /only for a concern this reviewer raised/,
    );
  });

  it("a judge answers on what was asked; a panel reads only works of the library", () => {
    const judgment = { concern: "r1-2", position: "concern_stands", reason: "x" };
    assert.deepEqual(validateJudgeAnswer({ judgments: [judgment] }, ["r1-2"]), []);
    assert.notDeepEqual(validateJudgeAnswer({ judgments: [judgment] }, ["r1-2", "r1-3"]), []);
    const one = { name: "a", knows: "b", asks: ["c"], reads: ["lib:S-1"] };
    const panel = { specialities: [one, one, one] };
    assert.deepEqual(validatePanelProposal(panel, ["lib:S-1"]), []);
    assert.match(JSON.stringify(validatePanelProposal(panel, [])), /not in the list/);
  });
});

it("a work that a reviewer has for themselves takes the place of the abstract that everybody has", () => {
  const work = { role: "source", title: "White 2005 (lib:S-1)", file: "x.txt" } as const;
  const round = {
    frozen: [
      ...frozen(),
      { ...work, id: "i2", revision: "abstract", given: "part" },
      { ...work, id: "i3", revision: "whole", given: "whole", only: ["r1", "r2"] },
      { ...work, id: "i4", title: "Munn 2013 (lib:S-2)", revision: "absent", given: "not" },
    ],
  } as unknown as ReviewRound;
  const ids = (items: readonly FrozenItem[]) => items.map((item) => item.id);
  assert.deepEqual(ids(readBy(round, "r1")), ["i1", "i3"]);
  assert.deepEqual(ids(readBy(round, "r3")), ["i1", "i2"]);
  assert.deepEqual(ids(toldTo(round, "r2")), ["i1", "i3", "i4"]);
});
