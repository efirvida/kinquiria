/** A research task, not another agent implementation: the Agent service owns execution. */
import { MAX_CRITERIA, type SessionConstraints } from "@kinquiria/harness";
import { InvalidParams } from "./errors.js";
import type { Methods } from "./methods.js";

/**
 * What the person asked of this session, to be stored for the tools to enforce (`discover_run`, `discover_screen`).
 * Nothing set means nothing stored and the tools behave as before. The session id is a label, never authorization.
 */
export function askConstraints(
  options: Methods["discover.ask"]["params"],
): SessionConstraints | undefined {
  const text = (name: "include" | "exclude") => {
    const value = options[name]?.trim();
    if (value !== undefined && value.length > MAX_CRITERIA)
      throw new InvalidParams(`${name} must be at most ${MAX_CRITERIA} characters`);
    return value === undefined || value === "" ? undefined : value;
  };
  const include = text("include");
  const exclude = text("exclude");
  const constraints: SessionConstraints = {
    ...(options.yearFrom === undefined ? {} : { yearFrom: options.yearFrom }),
    ...(options.yearTo === undefined ? {} : { yearTo: options.yearTo }),
    ...(options.providers === undefined ? {} : { providers: [...options.providers] }),
    ...(options.limit === undefined ? {} : { limit: options.limit }),
    ...(options.screenLimit === undefined || options.screenLimit === 0
      ? {}
      : { screenLimit: options.screenLimit }),
    ...(include === undefined ? {} : { include }),
    ...(exclude === undefined ? {} : { exclude }),
  };
  return Object.keys(constraints).length === 0 ? undefined : constraints;
}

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
    "Plan 3-8 typed queries using ADR-0008 syntax: AND/OR/NOT and quoted phrases. Most providers cannot express field prefixes (title:, abstract:) and Crossref takes only plain terms and phrases (an OR is asked as at most six separate searches, NOT is refused), so write mostly plain queries without field prefixes, and include at least two simple queries (an AND of 2-4 plain terms or phrases, no OR, no fields) that every provider can run, plus broader ones with OR groups. A provider that cannot express a query says so in the run's coverage; widen or simplify the query rather than accepting a thin result. When the question spans several parts (groups of species, practices, materials, places, outcomes), give each part its own query instead of one query for all of them: a wide query is cut at its first records and the rest is never seen. State the plan and the options, then run the queries with discover_run and an explicit bounded request budget. One budget is shared by every query of the call, and each provider takes one request per query (PubMed two), so ask for at least two requests per provider per query (5 queries on 3 providers: 30 or more); a provider that reports budget_exhausted was not asked: run its queries again before screening.",
    "If the result has `cut`, those queries have more records than were read. Before screening, call discover_run ONCE more (same sessionId) with up to 8 narrower queries that together cover what was cut, one part each (one group, one practice, one place, one outcome), and then go on even if some are cut again: say in the summary which ones.",
    options.screenLimit === undefined || options.screenLimit === 0
      ? "After the queries, screen EVERY work found: call discover_screen once with the sessionId and the research question, without runId and with no limit: it takes everything the session found."
      : `After the queries, call discover_screen once with the sessionId, the research question and limit ${firstScreen(options.screenLimit)}, without runId, so that it chooses among everything the session found: the person asked to screen at most ${options.screenLimit} works in this session, so the rest stay not assessed on purpose.${refinementReserve(options.screenLimit) > 0 ? ` The other ${refinementReserve(options.screenLimit)} are kept for the refinement round.` : ""}`,
    "discover_screen judges each work with its own independent and blind judge, so judges cannot influence each other. Do NOT read abstracts yourself and do NOT propose verdicts with discover_judge for the works: that would make one reader see many works. If discover_screen reports failed works or remaining works you were allowed to judge, call it once more to continue; never page through the results by hand.",
    ...(options.include?.trim() || options.exclude?.trim()
      ? [
          "The person set inclusion or exclusion criteria for this search. They are applied by discover_screen to every judge: do not apply or restate them yourself.",
        ]
      : []),
    ...refinement(options, sessionId),
    "Never import: importing is the person's action in the app. Do not call discover_import or accept candidates. Nothing is imported by this task.",
    "Finally summarise the counts (found, screened, relevant, not relevant, unclear and not assessed), the share of new relevant works the refinement round added (when it ran) and say these are proposals, not the person's judgments, and that this search is a sample of the literature, not all of it.",
  ].join("\n");
}

/**
 * Works of the person's screen limit kept for the refinement round: a third, rounded down. Without it the first
 * screening uses the whole limit and the round, which screens only the new works, never has any left.
 */
function refinementReserve(screenLimit: number): number {
  return Math.floor(screenLimit / 3);
}

/** How many works the first screening may judge: the limit less what the refinement round keeps. */
function firstScreen(screenLimit: number): number {
  return screenLimit - refinementReserve(screenLimit);
}

/** One refinement round after the first screening, driven by the figures `discover_status` reports. */
function refinement(options: Methods["discover.ask"]["params"], sessionId: string): string[] {
  const limited = options.screenLimit !== undefined && options.screenLimit > 0;
  return [
    `After screening, do ONE refinement round and then stop. Call discover_status with sessionId ${JSON.stringify(sessionId)}.${limited ? " If its session.left is 0 the person's screening limit is used up: skip the round and say so." : ""} If no work was judged relevant, skip the round and say so. Otherwise read the titles and keywords of the works judged relevant with discover_get (runId, verdict "relevant", paging by offset), write at most 3 new queries that use terms you had not used before, run them with discover_run (same sessionId), call discover_screen once on that new run so only the new works are judged, and then stop: no second round. Read the run's novelty in discover_status (new, seen, newRelevant) and report the share of new relevant works that round added.`,
  ];
}

/** The candidates of one expansion screened by independent judges: one tool call, counts back, proposals only. */
export function buildScreenExpansionPrompt(
  workspace: string,
  options: Methods["discover.screenExpansion"]["params"],
): string {
  return [
    `Research question: ${options.question}`,
    `Use this absolute project directory as workspace: ${workspace}`,
    `Screen the candidates of the expansion ${JSON.stringify(options.expansionId)}.`,
    "The tool discover_screen is already available: call it directly. Do NOT call capability_describe or capability_search for it, and never ask the person to send another message to continue.",
    `Call discover_screen exactly once, with expansionId ${JSON.stringify(options.expansionId)} (no runId) and the research question above. Do not run a search, do not expand again and do not judge any work yourself with discover_judge.`,
    "Never import and never accept a candidate: importing and accepting are the person's actions in the app.",
    "Finally summarise the counts the tool returned (assessed, relevant, not relevant, unclear, those already judged before, which the tool calls skipped, and those that failed or are left; leave out what is 0), in the words of a reader and without the id of the expansion, which the person never sees, and say these are proposals, not the person's judgments.",
  ].join("\n");
}

/** One work judged again now that its abstract can be read: one reader, one work, one proposal. */
export function buildReassessPrompt(
  workspace: string,
  options: Methods["discover.reassess"]["params"],
): string {
  return [
    `Research question: ${options.question}`,
    `Use this absolute project directory as workspace: ${workspace}`,
    `Assess ONE work again: ${JSON.stringify(options.key)}. An agent proposal for it exists from a packet with the title only.`,
    "The tools discover_get and discover_judge are already available: call them directly. Do NOT call capability_describe or capability_search for them, and never ask the person to send another message to continue.",
    `Call discover_get once with keys [${JSON.stringify(options.key)}] and read the work, its abstract included. If the work has no abstract, say so in one sentence and record nothing.`,
    `Otherwise judge it against the research question alone, and record exactly one proposal with discover_judge: key ${JSON.stringify(options.key)}, packet "with_abstract", a verdict (relevant, not_relevant or unclear) and a one-line reason. Do not touch any other work and do not run a search or screen anything else.`,
    "A person's own judgment is never replaced; if there is one, say so and record nothing.",
    "Never import: importing is the person's action in the app. Finally say the verdict and the reason, and that it is a proposal, not the person's judgment.",
  ].join("\n");
}
