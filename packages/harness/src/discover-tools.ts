/** Agent discovery operations: bounded summaries, explicit screening packets and a human import gate. */
import { isAbsolute, resolve } from "node:path";
import { budgeted, fetchHttp, parseQuery } from "@kinquiria/discovery";
import { LibraryCatalog } from "@kinquiria/library";
import { verifyDiscoverWorks } from "./discover-doi.js";
import { importWorks } from "./discover-import.js";
import {
  allJudgments,
  DISCOVER_DIRECTORY,
  effective,
  judge,
  listRuns,
  type NewRun,
  type Packet,
  readExpansion,
  readJudgment,
  readRun,
  readSessionConstraints,
  readWork,
  recordRun,
  relevanceCounts,
  type StoredWork,
  saveProposedWorks,
  screenedInSession,
  VERDICTS,
  type Verdict,
  validateRunSessionId,
  workKey,
} from "./discover-store.js";
import {
  coverageRecord,
  DISCOVERY_PROVIDERS,
  MAX_SEARCH_LIMIT,
  type SearchContext,
  searchProvidersDetailed,
} from "./discovery-tools.js";
import { assertLedgerTree, LIBRARY_REGISTRY_ENV, workspacePath } from "./pdf.js";
import { readProjectLibraries, resolveProjectLibraryPath } from "./project-libraries.js";

/** The search limits and the run's coverage record, for the server (which reads this module through the index). */
export {
  coverageRecord,
  MAX_SEARCH_LIMIT,
  PERSON_SEARCH_LIMIT,
  type ProviderCount,
} from "./discovery-tools.js";

import { type ConfirmUi, WRITE_ACTOR } from "./write-tools.js";

function bound(value: number, name: string, min: number, max: number): void {
  if (!Number.isInteger(value) || value < min || value > max)
    throw new Error(`${name} must be an integer from ${min} to ${max}`);
}
export function checkDiscoverWorkspace(workspace: string): void {
  assertLedgerTree(workspace, workspacePath(workspace, DISCOVER_DIRECTORY));
}
/** A library of the project that already holds the work. */
export interface InLibrary {
  readonly libraryId: string;
  readonly sourceId: string;
}
export function discoverSummary(work: StoredWork, inLibrary?: InLibrary) {
  return {
    key: work.key,
    title: work.title,
    year: work.year,
    venue: work.venue,
    hasAbstract: Boolean(work.abstract),
    ...(inLibrary === undefined ? {} : { inLibrary }),
  };
}

/**
 * Which works are already in a library on the project's path, by the discovery import record or by DOI / arXiv
 * identity in the library's catalogue. The tool process has no server, so it reads the project's libraries
 * itself: the registry the session was started with when there is one, else the libraries of the project file.
 * Each catalogue is opened once per lookup (one tool call) and only when a work needs it. A library that cannot
 * be read is left out: this is a hint to the agent, never a gate.
 */
/** The libraries of the project that can be read, each with its folder, in the order of the project. */
export function libraryPlaces(workspace: string): { id: string; root: string }[] {
  const places: { id: string; root: string }[] = [];
  try {
    const registry = process.env[LIBRARY_REGISTRY_ENV];
    const found: { id: string; root: string | undefined }[] =
      registry === undefined || registry === ""
        ? (readProjectLibraries({ projectDir: workspace }).libraries ?? []).map((library) => ({
            id: library.id,
            root: library.root,
          }))
        : resolveProjectLibraryPath({ projectDir: workspace, registry }).map((location) => ({
            id: location.id,
            root:
              location.status === "ok" || location.status === "unnamed" ? location.root : undefined,
          }));
    for (const { id, root } of found) {
      if (root === undefined) continue;
      const absolute = isAbsolute(root) ? root : resolve(workspace, root);
      try {
        assertLedgerTree(workspace, absolute, { reading: true });
        places.push({ id, root: absolute });
      } catch {
        // outside the project or unreadable: not consulted
      }
    }
  } catch {
    // no readable project configuration: nothing to say
  }
  return places;
}
export function libraryLookup(workspace: string): (work: StoredWork) => InLibrary | undefined {
  let places: { id: string; root: string }[] | undefined;
  const catalogs = new Map<string, LibraryCatalog | undefined>();
  const load = () => {
    places ??= libraryPlaces(workspace);
    return places;
  };
  const catalogOf = (id: string, root: string) => {
    if (!catalogs.has(id)) {
      try {
        catalogs.set(id, LibraryCatalog.open(root));
      } catch {
        catalogs.set(id, undefined);
      }
    }
    return catalogs.get(id);
  };
  return (work) => {
    const recorded = [work.imported, ...(work.importedTo ?? [])].filter(
      (item): item is NonNullable<typeof item> => item !== undefined,
    );
    for (const place of load()) {
      const done = recorded.find((item) => item.libraryId === place.id);
      if (done) return { libraryId: place.id, sourceId: done.sourceId };
      const catalog = catalogOf(place.id, place.root);
      if (catalog === undefined) continue;
      for (const [scheme, value] of [
        ["doi", work.doi],
        ["arxiv", work.arxiv],
      ] as const) {
        if (value === undefined || value === "") continue;
        const source = catalog.byIdentifier(scheme, value)[0];
        if (source) return { libraryId: place.id, sourceId: source.id };
      }
    }
    return undefined;
  };
}

/**
 * What the person's constraints for the session change in a call. The session id is a label, not authorization:
 * it only selects a small file the app wrote, so a made-up id gets no constraints and today's behaviour.
 */
function appliedConstraints(
  workspace: string,
  sessionId: string | undefined,
  queries: DiscoverRunRequest["queries"],
): {
  queries: DiscoverRunRequest["queries"];
  /** What the person asked of each provider, instead of the agent's own number. */
  limit?: number;
  report?: { applied: Record<string, unknown>; overridden: string[] };
} {
  const stored = readSessionConstraints(workspace, sessionId);
  if (
    stored === undefined ||
    (stored.yearFrom === undefined &&
      stored.yearTo === undefined &&
      stored.providers === undefined &&
      stored.limit === undefined)
  )
    return { queries };
  const overridden: string[] = [];
  const same = (a: readonly string[] | undefined, b: readonly string[]) =>
    a !== undefined && a.length === b.length && b.every((item) => a.includes(item));
  const next = queries.map((query, index) => {
    const out: Record<string, unknown> = { ...query };
    for (const name of ["yearFrom", "yearTo"] as const) {
      const value = stored[name];
      if (value === undefined) continue;
      if (query[name] !== value) overridden.push(`${name} of query ${index + 1}`);
      out[name] = value;
    }
    if (stored.providers !== undefined) {
      if (!same(query.providers, stored.providers))
        overridden.push(`providers of query ${index + 1}`);
      out.providers = [...stored.providers];
    }
    return out as unknown as DiscoverRunRequest["queries"][number];
  });
  return {
    queries: next,
    ...(stored.limit === undefined ? {} : { limit: stored.limit }),
    report: {
      applied: {
        ...(stored.limit === undefined ? {} : { limit: stored.limit }),
        ...(stored.yearFrom === undefined ? {} : { yearFrom: stored.yearFrom }),
        ...(stored.yearTo === undefined ? {} : { yearTo: stored.yearTo }),
        ...(stored.providers === undefined ? {} : { providers: [...stored.providers] }),
      },
      overridden,
    },
  };
}
export const MAX_RUN_QUERIES = 10;
export const MAX_RUN_REQUESTS = 100;

/** What Crossref counts are the records with any of the words, so its total says nothing of a search being too wide. */
const COUNTS_ANY_WORD = new Set(["crossref"]);

/** The searches that have more than was read of them: what is left was not seen by anybody. */
function cutQueries(queries: NewRun["queries"]) {
  return queries.flatMap(({ query, coverage }, index) => {
    const most = coverage
      .filter((one) => !COUNTS_ANY_WORD.has(one.provider))
      .map((one) => ({ provider: one.provider, read: one.returned ?? 0, total: one.total ?? 0 }))
      .filter((one) => one.read > 0 && one.total > one.read)
      .sort((a, b) => b.total - a.total)[0];
    return most === undefined ? [] : [{ n: index + 1, query, ...most }];
  });
}

export interface DiscoverRunRequest {
  readonly sessionId?: string;
  readonly workspace: string;
  readonly question: string;
  readonly queries: readonly {
    readonly query: string;
    readonly providers?: readonly string[];
    readonly yearFrom?: number;
    readonly yearTo?: number;
  }[];
  readonly requestBudget: number;
  readonly limit?: number;
}

/** All queries share a single HTTP budget, and publish one visible run. No abstracts in the result. */
export async function runDiscover(
  request: DiscoverRunRequest,
  context: SearchContext & { readonly model?: string; readonly signal?: AbortSignal },
) {
  checkDiscoverWorkspace(request.workspace);
  validateRunSessionId(request.sessionId);
  bound(request.requestBudget, "requestBudget", 1, MAX_RUN_REQUESTS);
  bound(request.queries.length, "queries", 1, MAX_RUN_QUERIES);
  if (typeof request.question !== "string" || !request.question.trim())
    throw new Error("question is required");
  if (request.limit !== undefined) bound(request.limit, "limit", 1, MAX_SEARCH_LIMIT);
  // What the person asked of this session wins over what the agent wrote in a query.
  const enforced = appliedConstraints(request.workspace, request.sessionId, request.queries);
  const planned = enforced.queries;
  const limit = enforced.limit ?? request.limit;
  // Validate every query before the first HTTP call, not after a successful sibling.
  for (const query of planned) {
    parseQuery(query.query);
    for (const provider of query.providers ?? DISCOVERY_PROVIDERS)
      if (!DISCOVERY_PROVIDERS.includes(provider)) throw new Error(`unknown provider: ${provider}`);
    if (query.yearFrom !== undefined) bound(query.yearFrom, "yearFrom", 1500, 2200);
    if (query.yearTo !== undefined) bound(query.yearTo, "yearTo", 1500, 2200);
    if (query.yearFrom !== undefined && query.yearTo !== undefined && query.yearFrom > query.yearTo)
      throw new Error("yearFrom must not exceed yearTo");
  }
  const registryHttp = context.http ?? fetchHttp({ userAgent: "kinquiria research harness" });
  const http = budgeted(registryHttp, request.requestBudget);
  const queries: NewRun["queries"][number][] = [];
  for (const query of planned) {
    const result = await searchProvidersDetailed(
      {
        ...query,
        requestBudget: request.requestBudget,
        ...(limit === undefined ? {} : { limit }),
      },
      { ...context, http },
    );
    queries.push({
      ...query,
      query: result.query,
      providers: query.providers ?? DISCOVERY_PROVIDERS,
      coverage: coverageRecord(result),
      works: result.found.map(({ work, ...provenance }) => ({ ...work, ...provenance })),
    });
  }
  const verified = await verifyDiscoverWorks(
    queries.flatMap((query) => query.works),
    {
      workspace: request.workspace,
      http: registryHttp,
      ...(context.signal ? { signal: context.signal } : {}),
      ...(context.now ? { now: context.now } : {}),
    },
  );
  const kept = new Set(verified.works.map((work) => work.entry));
  const byEntry = new Map(verified.works.map((work) => [work.entry, work]));
  checkDiscoverWorkspace(request.workspace);
  const run = recordRun(request.workspace, {
    ts: (context.now ?? (() => new Date()))().toISOString(),
    origin: "agent",
    question: request.question,
    ...(request.sessionId === undefined ? {} : { sessionId: request.sessionId }),
    ...(context.model === undefined ? {} : { model: context.model }),
    queries: queries.map((query) => ({
      ...query,
      works: query.works
        .filter((work) => kept.has(work.entry))
        .map((work) => byEntry.get(work.entry) as typeof work),
    })),
    rejected: verified.rejected,
    doiChecks: verified.doiChecks,
  });
  const inLibrary = libraryLookup(request.workspace);
  const cut = cutQueries(queries);
  return {
    runId: run.id,
    ...(enforced.report === undefined ? {} : { constraints: enforced.report }),
    hiddenDoiNotFound: verified.rejected.length,
    doiUnverified: new Set(
      verified.works.filter((work) => work.doiStatus === "unverified").map(workKey),
    ).size,
    queries: run.queries.map((query, index) => ({
      n: index + 1,
      query: query.query,
      coverage: query.coverage,
    })),
    ...(cut.length === 0 ? {} : { cut }),
    doiChecks: verified.doiChecks,
    merged: run.keys.length,
    duplicates: run.hits - run.keys.length,
    works: run.keys.slice(0, 100).flatMap((key) => {
      const work = readWork(request.workspace, key);
      return work === undefined ? [] : [discoverSummary(work, inLibrary(work))];
    }),
  };
}

export interface DiscoverGetRequest {
  readonly workspace: string;
  readonly keys?: readonly string[];
  readonly runId?: string;
  readonly expansionId?: string;
  readonly offset?: number;
  readonly limit?: number;
  /** Only the works whose effective judgment (a person's, else an agent's) has this verdict. */
  readonly verdict?: Verdict;
}
/** Read a bounded screening packet, not the raw ingestion payload. */
export function getDiscover(request: DiscoverGetRequest) {
  checkDiscoverWorkspace(request.workspace);
  bound(request.offset ?? 0, "offset", 0, Number.MAX_SAFE_INTEGER);
  bound(request.limit ?? 25, "limit", 1, 25);
  const run = request.runId === undefined ? undefined : readRun(request.workspace, request.runId);
  const expansion =
    request.expansionId === undefined
      ? undefined
      : readExpansion(request.workspace, request.expansionId);
  if (request.runId !== undefined && run === undefined) throw new Error("run not found");
  if (request.expansionId !== undefined && expansion === undefined)
    throw new Error("expansion not found");
  if (request.verdict !== undefined && !VERDICTS.includes(request.verdict))
    throw new Error("invalid verdict");
  const keys = [
    ...new Set(
      request.keys ?? run?.keys ?? expansion?.candidates.map((candidate) => candidate.key) ?? [],
    ),
  ].filter(
    (key) =>
      request.verdict === undefined ||
      effective(readJudgment(request.workspace, key))?.verdict === request.verdict,
  );
  const inLibrary = libraryLookup(request.workspace);
  const offset = request.offset ?? 0;
  return {
    total: keys.length,
    offset,
    works: keys.slice(offset, offset + (request.limit ?? 25)).flatMap((key) => {
      const work = readWork(request.workspace, key);
      if (work === undefined) return [];
      return [
        {
          ...discoverSummary(work, inLibrary(work)),
          authors: work.authors,
          keywords: (work.fields ?? work.entry.fields).keywords,
          doi: work.doi,
          arxiv: work.arxiv,
          abstract: work.abstract?.slice(0, 1500),
          judgments: readJudgment(request.workspace, key),
          imported: work.imported,
        },
      ];
    }),
  };
}
/**
 * The works any run of `sessionId` created before run `runId` already found. `runs` is the store's list,
 * newest first, so the earlier runs are the ones after `runId`.
 */
export function keysFoundEarlier(
  runs: readonly {
    readonly id: string;
    readonly sessionId?: string;
    readonly keys: readonly string[];
  }[],
  runId: string,
  sessionId: string,
): Set<string> {
  const found = new Set<string>();
  const at = runs.findIndex((run) => run.id === runId);
  if (at < 0) return found;
  for (const run of runs.slice(at + 1))
    if (run.sessionId === sessionId) for (const key of run.keys) found.add(key);
  return found;
}
export interface DiscoverStatusRequest {
  readonly workspace: string;
  /** Only the runs of this agent session; also reports that session's screening budget. */
  readonly sessionId?: string;
}
/**
 * Recent runs and the figures a refinement round needs. For a run of an agent session: how many of its works
 * were new, how many an earlier run of the same session had already found, and how many of the new ones are
 * judged relevant (a person's judgment, else an agent's proposal).
 */
export function discoverStatus(request: DiscoverStatusRequest) {
  checkDiscoverWorkspace(request.workspace);
  validateRunSessionId(request.sessionId);
  const runs = listRuns(request.workspace);
  const judgments = allJudgments(request.workspace);
  const novelty = new Map<string, { new: number; seen: number; newRelevant: number }>();
  for (const run of runs) {
    if (run.sessionId === undefined) continue;
    const before = keysFoundEarlier(runs, run.id, run.sessionId);
    const fresh = run.keys.filter((key) => !before.has(key));
    novelty.set(run.id, {
      new: fresh.length,
      seen: run.keys.length - fresh.length,
      newRelevant: fresh.filter((key) => effective(judgments.get(key))?.verdict === "relevant")
        .length,
    });
  }
  const shown = runs
    .filter((run) => request.sessionId === undefined || run.sessionId === request.sessionId)
    .slice(0, 25)
    .map((run) => ({
      id: run.id,
      question: run.question,
      counts: { queries: run.queries.length, hits: run.hits, unique: run.keys.length },
      ...(novelty.has(run.id) ? { novelty: novelty.get(run.id) } : {}),
    }));
  const limit = readSessionConstraints(request.workspace, request.sessionId)?.screenLimit;
  const screened =
    request.sessionId === undefined
      ? new Set<string>()
      : screenedInSession(request.workspace, request.sessionId, runs, judgments);
  return {
    runs: shown,
    relevanceCounts: relevanceCounts(request.workspace),
    ...(limit === undefined || limit === 0
      ? {}
      : {
          session: {
            screenLimit: limit,
            screened: screened.size,
            left: Math.max(0, limit - screened.size),
          },
        }),
  };
}

export interface DiscoverJudgeRequest {
  readonly workspace: string;
  readonly judgments: readonly {
    readonly key: string;
    readonly verdict: Verdict;
    readonly reason: string;
    readonly packet: Packet;
  }[];
}
/** Only the agent slot is writable here. Validate the entire batch before recording any proposal. */
export function judgeDiscover(
  request: DiscoverJudgeRequest,
  context: { readonly model?: string; readonly now?: () => Date },
) {
  checkDiscoverWorkspace(request.workspace);
  bound(request.judgments.length, "judgments", 1, 50);
  for (const judgment of request.judgments) {
    if (!VERDICTS.includes(judgment.verdict)) throw new Error("invalid verdict");
    if (
      typeof judgment.reason !== "string" ||
      !judgment.reason.trim() ||
      judgment.reason.length > 300
    )
      throw new Error("reason is required and must not exceed 300 characters");
    if (!["titles_only", "with_abstract"].includes(judgment.packet))
      throw new Error("invalid packet");
    if (readWork(request.workspace, judgment.key) === undefined)
      throw new Error(`work not found: ${judgment.key}`);
  }
  const ts = (context.now ?? (() => new Date()))().toISOString();
  return {
    judgments: request.judgments.map((judgment) =>
      judge(request.workspace, judgment.key, {
        by: "agent",
        verdict: judgment.verdict,
        reason: judgment.reason,
        packet: judgment.packet,
        ts,
        ...(context.model === undefined ? {} : { model: context.model }),
      }),
    ),
  };
}

/** A model can request import, never approve it. Recheck judgments after the person answers. */
/** Works proposed at once: more is a search, and its place is Discover. */
const MOST_PROPOSED = 10;

/**
 * Proposes works found online for what the library does not say (ADR-0018 decision 20). The person sees them in the
 * conversation and adds the ones they want; nothing enters a library here, and the agent has no way to accept.
 */
export function proposeWorks(
  request: {
    readonly workspace: string;
    readonly gap: string;
    readonly works: readonly Omit<DiscoverJudgeRequest["judgments"][number], "verdict">[];
  },
  context: { readonly model?: string; readonly now?: () => Date },
) {
  bound(request.works.length, "works", 1, MOST_PROPOSED);
  const gap = request.gap.trim();
  if (gap === "" || gap.length > 300)
    throw new Error("gap is required and must not exceed 300 characters");
  const inLibrary = libraryLookup(request.workspace);
  const works = [...new Map(request.works.map((work) => [work.key, work])).values()];
  const held = works.flatMap(({ key }) => {
    const work = readWork(request.workspace, key);
    const place = work && inLibrary(work);
    return place === undefined ? [] : [{ key, ...place }];
  });
  // What the person already said is not relevant is not offered to them again.
  const dismissed = works.flatMap(({ key }) =>
    readJudgment(request.workspace, key)?.person?.verdict === "not_relevant" ? [key] : [],
  );
  const missing = works.filter(
    ({ key }) => !dismissed.includes(key) && !held.some((one) => one.key === key),
  );
  const left = {
    ...(held.length === 0 ? {} : { held }),
    ...(dismissed.length === 0 ? {} : { dismissed }),
  };
  if (missing.length === 0)
    return {
      proposed: 0,
      ...left,
      next: "Nothing was proposed. Read the works in `held` with library_read; the person said that those in `dismissed` are not relevant.",
    };
  judgeDiscover(
    {
      workspace: request.workspace,
      judgments: missing.map((work) => ({ ...work, verdict: "relevant" as const })),
    },
    context,
  );
  const { id } = saveProposedWorks(request.workspace, {
    ts: (context.now ?? (() => new Date()))().toISOString(),
    gap,
    works: missing.map(({ key, reason, packet }) => ({ key, reason, packet })),
    ...(context.model === undefined ? {} : { model: context.model }),
  });
  return {
    proposalId: id,
    proposed: missing.length,
    ...left,
    next: "The person sees these works under your answer, each with your reason, and adds the ones they want: do not list them again, and do not name this tool to them. They are not in the library until then.",
  };
}

export async function importDiscover(
  request: {
    readonly workspace: string;
    readonly libraryRoot: string;
    readonly keys: readonly string[];
    readonly includeNotRelevant?: readonly string[];
  },
  context: { readonly ui: ConfirmUi; readonly now?: () => Date },
) {
  if (!context.ui.hasUI)
    throw new Error(
      "importing discovery works needs a person to confirm it; this session has no interactive user",
    );
  checkDiscoverWorkspace(request.workspace);
  bound(request.keys.length, "keys", 1, 50);
  if (request.includeNotRelevant !== undefined)
    bound(request.includeNotRelevant.length, "includeNotRelevant", 0, 50);
  const selected = () =>
    [...new Set(request.keys)].filter(
      (key) =>
        effective(readJudgment(request.workspace, key))?.verdict !== "not_relevant" ||
        request.includeNotRelevant?.includes(key),
    );
  const shown = selected();
  const summary = shown
    .map((key) => `${readWork(request.workspace, key)?.title ?? key} (${key})`)
    .join("\n");
  if (
    shown.length === 0 ||
    !(await context.ui.confirm(
      "Import selected works?",
      `${summary}\nLibrary: ${request.libraryRoot}\nOnly these works will be submitted to library admission; ambiguous entries stay pending.`,
    ))
  )
    return {
      imported: [],
      problems: [],
      skipped: request.keys.filter((key) => !shown.includes(key)),
    };
  checkDiscoverWorkspace(request.workspace);
  const keys = selected().filter((key) => shown.includes(key));
  const result = await importWorks({
    ...request,
    keys,
    actor: WRITE_ACTOR,
    ...(context.now === undefined ? {} : { now: context.now }),
  });
  // Read after the import: a work it admitted or matched carries its import record, so no catalogue opens for it.
  const inLibrary = libraryLookup(request.workspace);
  return {
    ...result,
    works: keys.flatMap((key) => {
      const work = readWork(request.workspace, key);
      return work === undefined ? [] : [discoverSummary(work, inLibrary(work))];
    }),
    skipped: request.keys.filter((key) => !keys.includes(key)),
  };
}
