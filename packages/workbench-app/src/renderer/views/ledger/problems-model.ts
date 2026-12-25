import type { Methods } from "@kinquiria/workbench-server/protocol";

export type ProblemList = Methods["problems.list"]["result"];
export type Problem = ProblemList["problems"][number];
export type Work = Problem["works"][number];
export type WorkRelation = Work["relation"];

/** What a work does about a problem; the first is what a new passage is until the person says something else. */
export const WORK_RELATIONS = ["poses", "resolves", "disputes", "addresses", "reaffirms"] as const;
/** What later works did, in the order it is read. */
export const LATER = ["resolves", "disputes", "addresses", "reaffirms"] as const;

/** The works a person kept. In a proposal every work is still the agent's, and they are what is judged. */
export const counted = ({ proposed, works }: Problem): readonly Work[] =>
  proposed ? works : works.filter((work) => !work.proposed);
export const worksThat = (problem: Problem, relation: WorkRelation): readonly Work[] =>
  counted(problem).filter((work) => work.relation === relation);

/** The works that state a problem, each once: "Moreau 2017, Haverkamp 2018". */
export const statedBy = (problem: Problem): string[] => [
  ...new Set(worksThat(problem, "poses").map(({ short }) => short)),
];

export const problemsShown = (
  problems: readonly Problem[],
  part: "kept" | "proposed",
  text: string,
): Problem[] => {
  const needle = text.trim().toLowerCase();
  return problems.filter(
    ({ id, text, scope, proposed }) =>
      proposed === (part === "proposed") && `${id} ${text} ${scope}`.toLowerCase().includes(needle),
  );
};
