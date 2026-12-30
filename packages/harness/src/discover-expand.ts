/** Bounded OpenAlex citation walks. Reaching a work is never a relevance judgment or admission. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { budgeted, type HttpClient, type HttpResponse, openAlexUsedUp } from "@kinquiria/discovery";
import { ingestProviderJson, LibraryCatalog, readLibraryManifest } from "@kinquiria/library";
import { DOI_CHECK_BUDGET, verifyDiscoverWorks } from "./discover-doi.js";
import { mergeFields } from "./discover-merge.js";
import {
  DISCOVER_DIRECTORY,
  type ExpansionAbout,
  type ExpansionRecord,
  recordExpansion,
  type StoredWork,
  saveWork,
  workKey,
} from "./discover-store.js";
import { assertLedgerTree, workspacePath } from "./pdf.js";

export interface ExpandFromSeedsRequest {
  readonly workspace: string;
  readonly libraryRoot: string;
  readonly libraryId?: string;
  /** Only these references of the library, by id, and not all of them. */
  readonly sourceIds?: readonly string[];
  /** The open problem the walk is made for; it is kept with the walk. */
  readonly about?: ExpansionAbout;
  readonly direction: "references" | "citations" | "both";
  readonly depth: number;
  readonly budget: number;
  /** Works outside these years are read, because the walk goes through them, and are not listed. */
  readonly yearFrom?: number;
  readonly yearTo?: number;
  readonly http: HttpClient;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly now?: () => Date;
  readonly signal?: AbortSignal;
  /** The OpenAlex key, sent as `api_key` on every request. Never stored in the record. Without it the free answers are used. */
  readonly openAlexKey?: string;
  /** Waiting between retries; a test passes one that does not wait. */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Told after every page fetched. A listener that throws is ignored. */
  readonly onProgress?: (event: ExpansionProgress) => void;
}

export interface ExpansionProgress {
  readonly kind: "page";
  /** Requests sent so far, of the budget. */
  readonly used: number;
  readonly budget: number;
  /** Works read so far. */
  readonly fetched: number;
}

interface OpenAlexWork {
  readonly id: string;
  readonly referenced_works?: readonly string[];
}
interface Candidate {
  work: StoredWork;
  node: OpenAlexWork;
  citedBy: Set<string>;
  cites: Set<string>;
  depth: number;
}
class Exhausted extends Error {}
class Cancelled extends Error {}
const MAX_SEEDS = 200;
const MAX_FRONTIER = 50;
const ATTEMPTS = 4;
const BACKOFF_BASE_MS = 1000;
const BACKOFF_CAP_MS = 30000;
/** Retry-After in seconds or as an HTTP date, else exponential backoff; always capped. */
function waitFor(response: HttpResponse, attempt: number, now: number): number {
  const backoff = Math.min(BACKOFF_BASE_MS * 2 ** attempt, BACKOFF_CAP_MS);
  const header = response.headers["retry-after"]?.trim();
  if (header === undefined || header === "") return backoff;
  if (/^\d+$/.test(header)) {
    const seconds = Number(header);
    return seconds > 0 ? Math.min(seconds * 1000, BACKOFF_CAP_MS) : backoff;
  }
  const date = Date.parse(header);
  if (Number.isNaN(date)) return backoff;
  return date - now > 0 ? Math.min(date - now, BACKOFF_CAP_MS) : backoff;
}
class Offline extends Error {}
const idOf = (value: string): string => value.replace(/^https?:\/\/openalex\.org\//i, "");
const references = (node: OpenAlexWork): string[] =>
  (Array.isArray(node.referenced_works) ? node.referenced_works : [])
    .filter((id): id is string => typeof id === "string")
    .map(idOf)
    .filter((id) => /^W\d+$/.test(id));
const SELECT =
  "id,doi,title,authorships,publication_year,primary_location,is_retracted,referenced_works,abstract_inverted_index";

/** Persist even interrupted walks. Own exhaustion is budget; a failing injected client is offline. */
export async function expandFromSeeds(request: ExpandFromSeedsRequest): Promise<ExpansionRecord> {
  if (!Number.isInteger(request.depth) || request.depth < 1 || request.depth > 3)
    throw new Error("depth must be an integer from 1 to 3");
  if (!Number.isInteger(request.budget) || request.budget < 1 || request.budget > 500)
    throw new Error("budget must be an integer from 1 to 500");
  if (!["references", "citations", "both"].includes(request.direction))
    throw new Error("invalid expansion direction");
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLedgerTree(request.workspace, root);
  assertLedgerTree(request.workspace, workspacePath(request.workspace, DISCOVER_DIRECTORY));
  if (!existsSync(join(root, "library"))) throw new Error("an existing library is required");
  const catalog = LibraryCatalog.open(root);
  const { sourceIds } = request;
  const from =
    sourceIds === undefined
      ? catalog.state.sources
      : catalog.state.sources.filter(({ id }) => sourceIds.includes(id));
  const allSeeds = from.flatMap((source) => {
    const doi = source.externalIds.find((id) => id.scheme === "doi")?.value;
    return doi === undefined ? [] : [doi];
  });
  const seeds = allSeeds.slice(0, MAX_SEEDS);
  const seedsDropped = allSeeds.length - seeds.length;
  let frontierDropped = 0;
  let fetched = 0;
  const sleep =
    request.sleep ??
    ((ms: number, until?: AbortSignal) => delay(ms, undefined, until ? { signal: until } : {}));
  const tell = (event: ExpansionProgress) => {
    try {
      request.onProgress?.(event);
    } catch {
      /* a listener never breaks the walk it watches */
    }
  };
  const libraryId = request.libraryId ?? readLibraryManifest(root)?.id;
  const candidates = new Map<string, Candidate>();
  const seedIds = new Set<string>();
  /** The DOI of each reference of the library the walk starts from, by its OpenAlex id. */
  const seedDois = new Map<string, string>();
  const visited = new Set<string>();
  let used = 0;
  const http = budgeted(
    {
      get: async (url, init) => {
        used++;
        return request.http.get(url, init);
      },
    },
    request.budget,
  );
  let stoppedBy: ExpansionRecord["stoppedBy"] = "done";
  let detail: string | undefined;

  // Every successful page is ingested separately: its entry and exact payload hash stay together.
  async function pages(filter: string, receive: (node: OpenAlexWork, work: StoredWork) => void) {
    let page = 1;
    while (true) {
      if (request.signal?.aborted) throw new Cancelled();
      const url = new URL("https://api.openalex.org/works");
      url.searchParams.set("filter", filter);
      url.searchParams.set("per_page", "50");
      url.searchParams.set("select", SELECT);
      if (page > 1) url.searchParams.set("page", String(page));
      if (request.env?.KINQUIRIA_MAILTO)
        url.searchParams.set("mailto", request.env.KINQUIRIA_MAILTO);
      if (request.openAlexKey) url.searchParams.set("api_key", request.openAlexKey);
      let response: HttpResponse | undefined;
      for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
        if (request.signal?.aborted) throw new Cancelled();
        if (used >= request.budget) throw new Exhausted();
        try {
          response = await http.get(url.toString(), {
            headers: { accept: "application/json" },
            ...(request.signal ? { signal: request.signal } : {}),
          });
        } catch (error) {
          if (request.signal?.aborted) throw new Cancelled();
          throw new Offline(error instanceof Error ? error.message : String(error));
        }
        const usedUp = openAlexUsedUp(response, request.openAlexKey !== undefined);
        if (usedUp !== undefined) throw new Error(usedUp);
        if (response.status !== 429 && response.status < 500) break;
        if (attempt < ATTEMPTS - 1) {
          try {
            await sleep(waitFor(response, attempt, Date.now()), request.signal);
          } catch {
            throw new Cancelled();
          }
        }
      }
      if (response === undefined) throw new Exhausted();
      if (response.status < 200 || response.status >= 300)
        throw new Error(`OpenAlex HTTP ${response.status}`);
      const parsed = JSON.parse(response.body) as {
        results?: OpenAlexWork[];
        meta?: { count?: number };
      };
      const ingested = ingestProviderJson(response.body, { provider: "openalex" });
      if (ingested.problems.length > 0) throw new Error(ingested.problems.join("; "));
      for (const entry of ingested.entries) {
        const node = parsed.results?.[entry.position];
        if (node === undefined || typeof node.id !== "string" || !/^W\d+$/.test(idOf(node.id)))
          continue;
        const f = entry.fields;
        receive(node, {
          key: workKey(f),
          ...Object.fromEntries(
            (
              ["title", "authors", "year", "doi", "arxiv", "abstract", "providerId"] as const
            ).flatMap((field) => (f[field] === undefined ? [] : [[field, f[field]]])),
          ),
          ...(f.container === undefined ? {} : { venue: f.container }),
          entry,
          format: ingested.format,
          adapterVersion: ingested.adapterVersion,
          payloadHash: ingested.payloadHash,
          provider: "openalex",
          foundBy: [],
        });
      }
      fetched += parsed.results?.length ?? 0;
      tell({ kind: "page", used, budget: request.budget, fetched });
      const count = parsed.results?.length ?? 0;
      if (count < 50 || (parsed.meta?.count !== undefined && page * 50 >= parsed.meta.count)) break;
      page++;
    }
  }
  async function batches(
    ids: readonly string[],
    field: string,
    receive: (node: OpenAlexWork, work: StoredWork) => void,
  ) {
    const unique = [...new Set(ids)];
    for (let i = 0; i < unique.length; i += 50)
      await pages(`${field}:${unique.slice(i, i + 50).join("|")}`, receive);
  }
  const rank = (a: Candidate, b: Candidate) =>
    b.citedBy.size + b.cites.size - (a.citedBy.size + a.cites.size) ||
    a.work.key.localeCompare(b.work.key);

  try {
    let frontier: OpenAlexWork[] = [];
    await batches(seeds, "doi", (node, work) => {
      if (work.doi !== undefined) seedDois.set(idOf(node.id), work.doi.toLowerCase());
      if (!seedIds.has(idOf(node.id))) frontier.push(node);
      seedIds.add(idOf(node.id));
    });
    for (let depth = 1; depth <= request.depth && frontier.length > 0; depth++) {
      const current = frontier.filter((node) => !visited.has(idOf(node.id)));
      for (const node of current) visited.add(idOf(node.id));
      const ids = new Set(current.map((node) => idOf(node.id)));
      const referrers = new Map<string, Set<string>>();
      for (const node of current) {
        for (const ref of references(node)) {
          const origins = referrers.get(ref) ?? new Set<string>();
          origins.add(idOf(node.id));
          referrers.set(ref, origins);
        }
      }
      const round = new Set<string>();
      const receive = (node: OpenAlexWork, work: StoredWork) => {
        const id = idOf(node.id);
        if (
          seedIds.has(id) ||
          (work.doi !== undefined && catalog.byIdentifier("doi", work.doi).length > 0)
        )
          return;
        const earlier = candidates.get(work.key);
        const candidate = earlier ?? {
          work,
          node,
          citedBy: new Set<string>(),
          cites: new Set<string>(),
          depth,
        };
        if (earlier)
          candidate.work = {
            ...candidate.work,
            fields: mergeFields(
              candidate.work.fields ?? candidate.work.entry.fields,
              work.fields ?? work.entry.fields,
            ),
          };
        if (request.direction !== "citations") {
          for (const origin of referrers.get(id) ?? []) candidate.citedBy.add(origin);
        }
        if (request.direction !== "references") {
          for (const ref of references(node)) if (ids.has(ref)) candidate.cites.add(ref);
        }
        candidates.set(work.key, candidate);
        round.add(work.key);
      };
      if (request.direction !== "citations")
        await batches(
          [...referrers.keys()].filter((id) => !seedIds.has(id)),
          "openalex",
          receive,
        );
      if (request.direction !== "references") await batches([...ids], "cites", receive);
      const ranked = [...round]
        .map((key) => candidates.get(key) as Candidate)
        .sort(rank)
        .filter((candidate) => !visited.has(idOf(candidate.node.id)));
      frontierDropped += Math.max(0, ranked.length - MAX_FRONTIER);
      frontier = ranked.slice(0, MAX_FRONTIER).map((candidate) => candidate.node);
    }
  } catch (error) {
    if (error instanceof Exhausted) stoppedBy = "budget";
    else if (error instanceof Cancelled) {
      stoppedBy = "error";
      detail = "cancelled";
    } else {
      stoppedBy = error instanceof Offline ? "offline" : "error";
      detail = error instanceof Error ? error.message : String(error);
    }
  }
  assertLedgerTree(request.workspace, workspacePath(request.workspace, DISCOVER_DIRECTORY));
  const { yearFrom, yearTo } = request;
  if (yearFrom !== undefined || yearTo !== undefined)
    for (const [key, { work }] of candidates) {
      const year = Number(work.year);
      // A work that states no year cannot be said to be outside them.
      if (year && (year < (yearFrom ?? year) || year > (yearTo ?? year))) candidates.delete(key);
    }
  // A work whose DOI is confirmed missing is never listed; the rest are merged by identity.
  const verified = await verifyDiscoverWorks(
    [...candidates.values()].map((candidate) => candidate.work),
    {
      workspace: request.workspace,
      http: request.http,
      maxChecks: DOI_CHECK_BUDGET,
      ...(request.signal ? { signal: request.signal } : {}),
      ...(request.now ? { now: request.now } : {}),
    },
  );
  const byEntry = new Map(verified.works.map((work) => [work.entry, work]));
  const canonical = new Map<string, Candidate>();
  for (const candidate of [...candidates.values()]
    .filter((item) => byEntry.has(item.work.entry))
    .sort(rank)) {
    const work = saveWork(request.workspace, {
      ...candidate.work,
      ...byEntry.get(candidate.work.entry),
    });
    const known = canonical.get(work.key);
    if (known) {
      for (const seed of candidate.citedBy) known.citedBy.add(seed);
      for (const seed of candidate.cites) known.cites.add(seed);
    } else canonical.set(work.key, { ...candidate, work });
  }
  const ranked = [...canonical.values()].sort(rank);
  const doisOf = (ids: ReadonlySet<string>) => {
    const dois = [...ids].flatMap((id) => seedDois.get(id) ?? []).sort();
    return dois.length === 0 ? {} : { citedByDois: dois };
  };
  const record = recordExpansion(request.workspace, {
    ts: (request.now ?? (() => new Date()))().toISOString(),
    ...(libraryId === undefined ? {} : { libraryId }),
    ...(request.about === undefined ? {} : { about: request.about }),
    direction: request.direction,
    depth: request.depth,
    budget: request.budget,
    used,
    seeds: seeds.length,
    ...(yearFrom === undefined ? {} : { yearFrom }),
    ...(yearTo === undefined ? {} : { yearTo }),
    ...(seedsDropped > 0 ? { seedsDropped } : {}),
    ...(frontierDropped > 0 ? { frontierDropped } : {}),
    doiChecks: verified.doiChecks,
    stoppedBy,
    rejected: verified.rejected,
    ...(detail === undefined ? {} : { detail }),
    candidates: ranked.map((candidate) => ({
      key: candidate.work.key,
      citedBy: candidate.citedBy.size,
      ...doisOf(candidate.citedBy),
      cites: candidate.cites.size,
      depth: candidate.depth,
    })),
  });
  for (const candidate of ranked)
    saveWork(request.workspace, { ...candidate.work, reachedBy: [{ expansionId: record.id }] });
  return record;
}
