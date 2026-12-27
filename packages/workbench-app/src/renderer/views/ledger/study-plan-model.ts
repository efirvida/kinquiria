import type { Methods } from "@kinquiria/workbench-server/protocol";

export type Plan = Methods["plan.read"]["result"];
export type PlanVersion = Plan["versions"][number];
export type PlanAnswers = Methods["plan.fix"]["params"]["plan"];
export type NamedClaim = Plan["found"][number];

export const BLANK: PlanAnswers = {
  question: "",
  expects: [],
  measures: "",
  analysis: "",
  excludes: "",
  wrong: "",
};
export const isBlank = ({ expects, ...said }: PlanAnswers): boolean =>
  [...expects, ...Object.values(said)].every((one) => one.trim() === "");

/** The answers of a version, to be changed. */
export const answersIn = ({
  question,
  expects,
  measures,
  analysis,
  excludes,
  wrong,
}: PlanVersion): PlanAnswers => ({
  question,
  expects: expects.map(({ text }) => text),
  measures,
  analysis,
  excludes,
  wrong,
});

export type PlanStanding = "none" | "draft" | "fixed";
/** `written`: what the person has typed since the plan was read. */
export const planStanding = (
  plan: Plan | undefined,
  written: PlanAnswers | undefined,
): PlanStanding =>
  plan !== undefined && plan.versions.length > 0
    ? "fixed"
    : isBlank(written ?? plan?.draft ?? BLANK)
      ? "none"
      : "draft";

/** What a claim can be said to answer: the expectations of the plan now, and the one it has when that left the plan. */
export function expectationsFor(
  plan: Plan | undefined,
  claim: Methods["ledger.claim"]["result"]["plan"],
): readonly { readonly id: string; readonly text: string }[] {
  const now = plan?.versions[0]?.expects ?? [];
  const { expectation: id, expects: text } = claim ?? {};
  return id === undefined || text === undefined || now.some((one) => one.id === id)
    ? now
    : [...now, { id, text }];
}
