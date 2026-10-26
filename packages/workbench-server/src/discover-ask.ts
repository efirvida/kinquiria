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
    "The discover tools are lazy. Call capability_describe for discover_run, discover_get, discover_judge and discover_status BEFORE use. A described capability is usable only on the next turn, not in the turn that describes it.",
    "Describe discover_import and discover_expand only if asked; this search does not ask for either.",
    "Plan 2-5 typed queries using ADR-0008 syntax: AND/OR/NOT, quoted phrases, title: and abstract: fields. State the plan and the options, then run the queries with discover_run and an explicit bounded request budget.",
    "Read abstracts with discover_get in pages of 25. Propose relevance with discover_judge, a one-line reason for each, and an honest packet: titles_only when no abstract was read, with_abstract only when an abstract was read.",
    "Never import: importing is the person's action in the app. Do not call discover_import or accept candidates. Nothing is imported by this task.",
    "Finally summarise the counts (found, screened, relevant, not relevant, unclear and not assessed) and say these are proposals, not the person's judgments.",
  ].join("\n");
}
