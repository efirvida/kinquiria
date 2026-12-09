/** Agent discovery operations: bounded summaries, explicit screening packets and a human import gate. */
import { budgeted, fetchHttp, parseQuery } from "@kinquiria/discovery";
import { verifyDiscoverWorks } from "./discover-doi.js";
import { importWorks } from "./discover-import.js";
import {
  DISCOVER_DIRECTORY,
  effective,
  judge,
  type NewRun,
  type Packet,
  readExpansion,
  readJudgment,
  readRun,
  readWork,
  recordRun,
  type StoredWork,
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
import { assertLedgerTree, workspacePath } from "./pdf.js";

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
export function discoverSummary(work: StoredWork) {
  return {
    key: work.key,
    title: work.title,
    year: work.year,
    venue: work.venue,
    hasAbstract: Boolean(work.abstract),
  };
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
  bound(request.requestBudget, "requestBudget", 1, 50);
  bound(request.queries.length, "queries", 1, 5);
  if (typeof request.question !== "string" || !request.question.trim())
    throw new Error("question is required");
  if (request.limit !== undefined) bound(request.limit, "limit", 1, MAX_SEARCH_LIMIT);
  // Validate every query before the first HTTP call, not after a successful sibling.
  for (const query of request.queries) {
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
  for (const query of request.queries) {
    const result = await searchProvidersDetailed(
      {
        ...query,
        requestBudget: request.requestBudget,
        ...(request.limit === undefined ? {} : { limit: request.limit }),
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
  });
  return {
    runId: run.id,
    hiddenDoiNotFound: verified.rejected.length,
    doiUnverified: new Set(
      verified.works.filter((work) => work.doiStatus === "unverified").map(workKey),
    ).size,
    queries: run.queries.map((query, index) => ({
      n: index + 1,
      query: query.query,
      coverage: query.coverage,
    })),
    doiChecks: verified.doiChecks,
    merged: run.keys.length,
    duplicates: run.hits - run.keys.length,
    works: run.keys.slice(0, 100).flatMap((key) => {
      const work = readWork(request.workspace, key);
      return work === undefined ? [] : [discoverSummary(work)];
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
  const keys = [
    ...new Set(
      request.keys ?? run?.keys ?? expansion?.candidates.map((candidate) => candidate.key) ?? [],
    ),
  ];
  const offset = request.offset ?? 0;
  return {
    total: keys.length,
    offset,
    works: keys.slice(offset, offset + (request.limit ?? 25)).flatMap((key) => {
      const work = readWork(request.workspace, key);
      if (work === undefined) return [];
      return [
        {
          ...discoverSummary(work),
          authors: work.authors,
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
  return {
    ...(await importWorks({
      ...request,
      keys,
      actor: WRITE_ACTOR,
      ...(context.now === undefined ? {} : { now: context.now }),
    })),
    skipped: request.keys.filter((key) => !keys.includes(key)),
  };
}
