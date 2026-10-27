/** A research task, not another agent implementation: the Agent service owns execution. */
import type { Methods } from "./methods.js";

export function buildAskPrompt(
  workspace: string,
  options: Methods["discover.ask"]["params"],
  sessionId: string,
): string {
  return [
    `Research question: ${options.question}`,
    `Pass sessionId: ${JSON.stringify(sessionId)} to every discover_run call to label this session's results. It is a display label only, not authorization.`,
    `Use this absolute project directory as workspace: ${workspace}`,
    `Years: ${options.yearFrom ?? "any"} to ${options.yearTo ?? "any"}.`,
    `Providers: ${options.providers?.join(", ") ?? "available discovery providers"}.`,
    `Use approved concepts for expansion: ${options.concepts === true ? "yes" : "no"}. Pending proposals must not be used.`,
    "The tools discover_run, discover_screen, discover_get, discover_judge and discover_status are already available: call them directly. Do NOT call capability_describe or capability_search for them, and never ask the person to send another message to continue.",
    "This search does not use discover_import or discover_expand.",
    "Plan 3-5 typed queries using ADR-0008 syntax: AND/OR/NOT and quoted phrases. Most providers cannot express field prefixes (title:, abstract:) and Crossref expresses only an AND of plain terms and phrases, so write mostly plain queries without field prefixes, and include at least two simple queries (an AND of 2-4 plain terms or phrases, no OR, no fields) that every provider can run, plus broader ones with OR groups. A provider that cannot express a query says so in the run's coverage; widen or simplify the query rather than accepting a thin result. State the plan and the options, then run the queries with discover_run and an explicit bounded request budget.",
    options.screenLimit === undefined || options.screenLimit === 0
      ? "After the queries, screen EVERY work of the run: call discover_screen once with the run id and the research question, with no limit."
      : `After the queries, call discover_screen once with the run id, the research question and limit ${options.screenLimit}: the person asked to screen at most ${options.screenLimit} works, so the rest stay not assessed on purpose.`,
    "discover_screen judges each work with its own independent and blind judge, so judges cannot influence each other. Do NOT read abstracts yourself and do NOT propose verdicts with discover_judge for the works: that would make one reader see many works. If discover_screen reports failed works or remaining works you were allowed to judge, call it once more to continue; never page through the results by hand.",
    "Never import: importing is the person's action in the app. Do not call discover_import or accept candidates. Nothing is imported by this task.",
    "Finally summarise the counts (found, screened, relevant, not relevant, unclear and not assessed) and say these are proposals, not the person's judgments.",
  ].join("\n");
}
