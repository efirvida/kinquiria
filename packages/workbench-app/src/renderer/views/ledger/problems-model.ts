import type { Methods } from "@kinquiria/workbench-server/protocol";

export type ProblemList = Methods["problems.list"]["result"];
export type Problem = ProblemList["problems"][number];
export type Work = Problem["works"][number];
export type WorkRelation = Work["relation"];

/** What a work does about a problem; the first is what a new passage is until the person says something else. */
export const WORK_RELATIONS = ["poses", "resolves", "disputes", "addresses", "reaffirms"] as const;
/** What later works did, in the order it is read. */
export const LATER = ["resolves", "disputes", "addresses", "reaffirms"] as const;

/** The library a problem rests on: it is the one of its works. */
export const libraryOf = ({ works }: Problem): string | undefined =>
  works[0]?.ref.replace(/:[^:]*$/, "");
/** The problems a person can say are the same as one: those kept in its library. */
export const mergeable = (problems: readonly Problem[], problem: Problem): Problem[] =>
  problems.filter(
    (other) =>
      other.id !== problem.id && !other.proposed && libraryOf(other) === libraryOf(problem),
  );

/** The works a person kept. In a proposal every work is still the agent's, and they are what is judged. */
export const counted = ({ proposed, works }: Problem): readonly Work[] =>
  proposed ? works : works.filter((work) => !work.proposed);
export const worksThat = (problem: Problem, relation: WorkRelation): readonly Work[] =>
  counted(problem).filter((work) => work.relation === relation);

/** The works that state a problem, each once: "Moreau 2017, Haverkamp 2018". */
export const statedBy = (problem: Problem): string[] => [
  ...new Set(worksThat(problem, "poses").map(({ short }) => short)),
];

/** A theme as a filter names it: two libraries can have one of the same id. */
export const themeKey = ({ libraryId, id }: Problem["themes"][number]): string =>
  `${libraryId}:${id}`;
/** The themes of the works that state these problems, by name. */
export const themesIn = (problems: readonly Problem[]): { key: string; name: string }[] =>
  [...new Map(problems.flatMap(({ themes }) => themes).map((one) => [themeKey(one), one.name]))]
    .map(([key, name]) => ({ key, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

/** What a work that solves a problem says is not known: the other problems it states, which the solution leaves open. */
export const leftOpen = (
  problems: readonly Problem[],
  problem: Problem,
  { ref }: Pick<Work, "ref">,
): Problem[] =>
  problems.filter(
    (other) =>
      other.id !== problem.id &&
      !other.proposed &&
      worksThat(other, "poses").some((work) => work.ref === ref),
  );

export const problemsShown = (
  problems: readonly Problem[],
  part: "kept" | "proposed",
  text: string,
  theme = "",
): Problem[] => {
  const needle = text.trim().toLowerCase();
  return problems.filter(
    ({ id, text, scope, proposed, themes, merged }) =>
      proposed === (part === "proposed") &&
      (theme === "" || themes.some((one) => themeKey(one) === theme)) &&
      // By the words of one that was merged into it too: whoever did not merge them looks for those.
      [{ id, text, scope }, ...merged].some((one) =>
        `${one.id} ${one.text} ${one.scope}`.toLowerCase().includes(needle),
      ),
  );
};
