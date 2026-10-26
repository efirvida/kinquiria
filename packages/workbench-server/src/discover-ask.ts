/** A research task, not another agent implementation: the Agent service owns execution. */
import type { Methods } from "./methods.js";

export function buildAskPrompt(
  workspace: string,
  options: Methods["discover.ask"]["params"],
): string {
  return [
    `Research question: ${options.question}`,
    `Use this absolute project directory as workspace: ${workspace}`,
    `Years: ${options.yearFrom ?? "any"} to ${options.yearTo ?? "any"}.`,
    `Providers: ${options.providers?.join(", ") ?? "available discovery providers"}.`,
    `Use approved concepts for expansion: ${options.concepts === true ? "yes" : "no"}. Pending proposals must not be used.`,
    "The tools discover_run, discover_get, discover_judge and discover_status are already available: call them directly. Do NOT call capability_describe or capability_search for them, and never ask the person to send another message to continue.",
    "This search does not use discover_import or discover_expand.",
    "Plan 3-5 typed queries using ADR-0008 syntax: AND/OR/NOT and quoted phrases. Most providers cannot express field prefixes (title:, abstract:) and Crossref expresses only an AND of plain terms and phrases, so write mostly plain queries without field prefixes, and include at least two simple queries (an AND of 2-4 plain terms or phrases, no OR, no fields) that every provider can run, plus broader ones with OR groups. A provider that cannot express a query says so in the run's coverage; widen or simplify the query rather than accepting a thin result. State the plan and the options, then run the queries with discover_run and an explicit bounded request budget.",
    "Screen at most 40 works, choosing the most promising by title and venue first; the rest stay not assessed on purpose, so the person gets results quickly. Do not page through every result.",
    "Read abstracts with discover_get in pages of 25. Propose relevance with discover_judge, a one-line reason for each, and an honest packet: titles_only when no abstract was read, with_abstract only when an abstract was read.",
    "Never import: importing is the person's action in the app. Do not call discover_import or accept candidates. Nothing is imported by this task.",
    "Finally summarise the counts (found, screened, relevant, not relevant, unclear and not assessed) and say these are proposals, not the person's judgments.",
  ].join("\n");
}
