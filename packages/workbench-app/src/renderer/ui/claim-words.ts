import { msg } from "@lingui/core/macro";

export type Outcome = "pass" | "fail" | "inconclusive" | "not_run";

/** The four check dimensions of a claim, always in this order. No score joins them (ADR-0001). `short` is for a cell. */
export const DIMENSIONS = [
  { id: "locator-validity", name: msg`Passage found`, short: msg`Passage` },
  { id: "semantic-support", name: msg`Source supports it`, short: msg`Support` },
  { id: "execution-reproduction", name: msg`Result repeated`, short: msg`Result` },
  { id: "methodological-assessment", name: msg`Method is sound`, short: msg`Method` },
] as const;
export type Dimension = (typeof DIMENSIONS)[number]["id"];
export type States = Readonly<Record<Dimension, Outcome>>;

/** The outcomes in the order the mockups list them. A pass in one dimension says nothing about the others. */
export const OUTCOMES: readonly Outcome[] = ["pass", "inconclusive", "fail", "not_run"];
export const OUTCOME_NAME = {
  pass: msg`Passed`,
  fail: msg`Failed`,
  inconclusive: msg`Inconclusive`,
  not_run: msg`Not checked`,
} as const;
/** The dot of each outcome: colour and shape, so it is never the colour alone (mockup.css). */
export const OUTCOME_DOT: Record<Outcome, string> = {
  pass: "s-supported",
  fail: "s-refuted",
  inconclusive: "s-inconclusive",
  not_run: "s-notrun",
};

const having = (states: States, outcome: Outcome): number =>
  DIMENSIONS.filter(({ id }) => states[id] === outcome).length;
/** How far the checks of a claim are, in counts. */
export const progressOf = (states: States) => ({
  done: DIMENSIONS.length - having(states, "not_run"),
  failed: having(states, "fail"),
  inconclusive: having(states, "inconclusive"),
});
