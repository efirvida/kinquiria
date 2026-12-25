/**
 * The Citations snapshot of a library (T55, ADR-0047 decision 3): the works that cite the library's
 * articles, read from the providers when asked and kept with the time they were read.
 *
 * Citations change, so the stored snapshot says when it was read (`asOf`), is `due` for a refresh once it
 * is older than the threshold, and is marked `stale` (not replaced) when a refresh fails. Nothing is
 * imported here: a citing work goes through `discover.import` like any other candidate.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  type CredentialStore,
  envCredentials,
  fileCredentials,
  type HttpClient,
} from "@kinquiria/discovery";
import {
  DISCOVER_DIRECTORY,
  readJudgment,
  readWork,
  type StoredWork,
  saveWork,
} from "@kinquiria/harness";
import { LibraryCatalog } from "@kinquiria/library";
import {
  DEFAULT_CAP,
  type Failure,
  type Seed,
  type WalkStatus,
  walkCiting,
} from "./discover-expand.js";
import { judgedRelevance, validateYears } from "./discover-state.js";
import { domainAsync, InvalidParams, refusal } from "./errors.js";
import type { LibraryService } from "./library-service.js";
import type { DiscoverWork, Methods } from "./methods.js";

export type CitationsResult = Methods["discover.citations"]["result"];
type Provider = CitationsResult["providers"][number];

/** A snapshot older than this is refreshed when the view is opened. */
export const THRESHOLD_HOURS = 24;
const OPENALEX = "openalex";
interface Stored {
  libraryId: string;
  asOf: string;
  asked: number;
  withoutDoi: number;
  requests: number;
  budget: number;
  capped: number;
  openalex: { status: WalkStatus; detail?: string; read: number; failed: number };
  failures: Failure[];
  works: { key: string; cites: string[] }[];
  /** The titles and DOIs of the asked articles at the time, for a library that later changed. */
  seeds: Record<string, { title: string; doi: string }>;
  failed?: { ts: string; reason: string };
  /** The years the person asked for; the works outside them stay in the snapshot. */
  yearFrom?: number;
  yearTo?: number;
}

/** The OpenAlex key, as the citations refresh and `discover.expand` both look for it. */
export function openAlexKey(options: {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly credentialsPath?: string;
  readonly credentials?: CredentialStore;
}): string | undefined {
  return (
    options.credentials?.get("OPENALEX_API_KEY") ??
    envCredentials(options.env).get("OPENALEX_API_KEY") ??
    (options.credentialsPath === undefined
      ? undefined
      : fileCredentials(options.credentialsPath, { env: options.env }).get("OPENALEX_API_KEY"))
  );
}
/** The reason a refresh or an expansion gives when there is no OpenAlex key. */
export const NO_KEY_REASON = "OpenAlex needs an API key";

export interface CitationsOptions {
  readonly projectDir: string;
  readonly library: LibraryService;
  readonly http: HttpClient;
  readonly now: () => Date;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly credentialsPath: string;
  readonly credentials?: CredentialStore;
  readonly changed: (libraryId: string) => void;
}

export function createCitationsService(options: CitationsOptions) {
  const workspace = resolve(options.projectDir);
  const fileOf = (libraryId: string) =>
    join(
      workspace,
      DISCOVER_DIRECTORY,
      "citations",
      `${createHash("sha256").update(libraryId).digest("hex").slice(0, 24)}.json`,
    );
  const load = (libraryId: string): Stored | undefined => {
    try {
      return JSON.parse(readFileSync(fileOf(libraryId), "utf8")) as Stored;
    } catch {
      return undefined;
    }
  };
  const store = (stored: Stored): void => {
    const path = fileOf(stored.libraryId);
    mkdirSync(join(path, ".."), { recursive: true });
    const temp = `${path}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(temp, `${JSON.stringify(stored, null, 2)}\n`);
    renameSync(temp, path);
  };
  const apiKey = (): string | undefined => openAlexKey(options);
  /** An HTTP client that refuses everything says so; the refusal is shown before anything is sent. */
  const grantless = () => typeof (options.http as { refused?: unknown }).refused === "number";
  const budgetFor = (seeds: number): number => {
    const set = Number(options.env.KINQUIRIA_CITATIONS_BUDGET);
    if (Number.isInteger(set) && set >= 1) return Math.min(set, 500);
    return Math.min(500, Math.ceil(seeds / 50) + seeds);
  };

  function target(libraryId: string) {
    const location = options.library.libraries().path.find((item) => item.id === libraryId);
    if (
      location === undefined ||
      location.root === undefined ||
      (location.status !== "ok" && location.status !== "unnamed")
    )
      throw refusal("not_found", "library {libraryId} is not available", { libraryId });
    return location.root;
  }
  function seedsOf(libraryId: string): { seeds: Seed[]; withoutDoi: number } {
    const catalog = LibraryCatalog.open(target(libraryId));
    const seeds: Seed[] = [];
    let withoutDoi = 0;
    for (const source of catalog.state.sources) {
      const doi = source.externalIds.find((id) => id.scheme === "doi")?.value;
      if (doi === undefined || doi === "") withoutDoi++;
      else seeds.push({ sourceId: source.id, doi, title: source.title ?? "" });
    }
    return { seeds, withoutDoi };
  }

  function libraryIndex() {
    const locations = options.library
      .libraries()
      .path.filter((location) => location.status === "ok" || location.status === "unnamed");
    const catalogs = new Map<string, LibraryCatalog>();
    return {
      locations,
      catalog: (id: string, root: string | undefined) => {
        if (root === undefined) return undefined;
        let found = catalogs.get(id);
        if (found === undefined) {
          found = LibraryCatalog.open(root);
          catalogs.set(id, found);
        }
        return found;
      },
    };
  }
  function inLibrary(
    work: StoredWork,
    index: ReturnType<typeof libraryIndex>,
  ): DiscoverWork["library"] {
    for (const location of index.locations) {
      const imported = [work.imported, ...(work.importedTo ?? [])].find(
        (item) => item?.libraryId === location.id,
      );
      if (imported) return { libraryId: location.id, sourceId: imported.sourceId };
      const catalog = index.catalog(location.id, location.root);
      if (catalog === undefined) continue;
      for (const [scheme, value] of [
        ["doi", work.doi],
        ["arxiv", work.arxiv],
      ] as const) {
        if (value === undefined) continue;
        const source = catalog.byIdentifier(scheme, value)[0];
        if (source) return { libraryId: location.id, sourceId: source.id };
      }
    }
    const imported = work.imported ?? work.importedTo?.[0];
    return imported ? { libraryId: imported.libraryId, sourceId: imported.sourceId } : null;
  }
  function rowOf(
    entry: { key: string; cites: string[] },
    stored: Stored,
    index: ReturnType<typeof libraryIndex>,
  ): DiscoverWork | undefined {
    const work = readWork(workspace, entry.key);
    if (work === undefined) return undefined;
    const f = work.fields ?? work.entry.fields;
    const urls = [
      ...new Set(
        [f.pdfUrl, ...(f.morePdfUrls ?? [])].filter(
          (url): url is string => typeof url === "string" && /^https?:\/\//.test(url),
        ),
      ),
    ];
    const details = Object.fromEntries(
      Object.entries({
        publisher: f.publisher,
        url: f.url,
        providerId: f.providerId,
        language: f.language,
        entryType: f.entryType,
        sourceType: f.sourceType,
        citations: f.citations,
        retracted: f.retracted,
      }).filter(([, value]) => value !== undefined && value !== ""),
    ) as NonNullable<DiscoverWork["details"]>;
    return {
      key: work.key,
      foundBy: [],
      providers: work.providers ?? [work.provider],
      library: inLibrary(work, index),
      access: { open: f.openAccess === true || urls.length > 0, pdfUrls: urls },
      details,
      relevance: judgedRelevance(readJudgment(workspace, work.key)),
      citing: {
        cites: entry.cites.map((sourceId) => ({
          sourceId,
          title: stored.seeds[sourceId]?.title ?? sourceId,
          ...(stored.seeds[sourceId]?.doi ? { doi: stored.seeds[sourceId].doi } : {}),
        })),
      },
      ...(f.title === undefined ? {} : { title: f.title }),
      ...(f.authors === undefined ? {} : { authors: f.authors }),
      ...(f.year === undefined ? {} : { year: f.year }),
      ...(f.container === undefined ? {} : { venue: f.container }),
      ...(f.doi === undefined ? {} : { doi: f.doi }),
      ...(f.abstract === undefined ? {} : { abstract: f.abstract }),
    };
  }

  const providersOf = (stored: Stored | undefined, seeds: number): Provider[] => {
    const o = stored?.openalex;
    return [
      {
        id: OPENALEX,
        name: "OpenAlex",
        status: o?.status ?? "not_asked",
        ...(o?.detail
          ? { detail: o.detail }
          : stored === undefined
            ? { detail: "not asked yet" }
            : {}),
        ...(stored
          ? {
              requests: stored.requests,
              budget: stored.budget,
              read: o?.read ?? 0,
              failed: o?.failed ?? 0,
            }
          : { budget: budgetFor(seeds) }),
      },
      {
        id: "crossref",
        name: "Crossref",
        status: "not_asked",
        detail: "Crossref does not list the works that cite a DOI",
      },
      {
        id: "semanticscholar",
        name: "Semantic Scholar",
        status: "not_asked",
        detail: "its citations endpoint is not wired yet",
      },
    ];
  };

  function view(libraryId: string): CitationsResult {
    const { seeds, withoutDoi } = seedsOf(libraryId);
    const stored = load(libraryId);
    const index = libraryIndex();
    const live = new Set(seeds.map((seed) => seed.sourceId));
    const inYears = ({ year }: DiscoverWork) => {
      const { yearFrom, yearTo } = stored ?? {};
      const n = Number(year);
      return !n || (n >= (yearFrom ?? n) && n <= (yearTo ?? n));
    };
    const all = stored
      ? stored.works
          .map((entry) => ({ ...entry, cites: entry.cites.filter((id) => live.has(id)) }))
          .filter((entry) => entry.cites.length > 0)
          .map((entry) => rowOf(entry, stored, index))
          .filter((row): row is DiscoverWork => row !== undefined)
          .sort(
            (a, b) =>
              (b.citing?.cites.length ?? 0) - (a.citing?.cites.length ?? 0) ||
              (b.details?.citations ?? 0) - (a.details?.citations ?? 0) ||
              a.key.localeCompare(b.key),
          )
      : [];
    const works = all.filter(inYears);
    const cited = new Set(works.flatMap((row) => row.citing?.cites.map((c) => c.sourceId) ?? []))
      .size;
    const asOfMs = stored ? Date.parse(stored.asOf) : Number.NaN;
    const due = !stored || !(options.now().getTime() - asOfMs < THRESHOLD_HOURS * 3_600_000);
    let blocked: CitationsResult["blocked"];
    let blockedReason: string | undefined;
    if (seeds.length === 0) {
      blocked = "no-doi";
      blockedReason = "No article in the library has a DOI to ask about";
    } else if (grantless()) {
      blocked = "no-grant";
      blockedReason = "Needs a network grant";
    } else if (apiKey() === undefined) {
      blocked = "no-key";
      blockedReason = NO_KEY_REASON;
    } else if (stored?.openalex.status === "out_of_budget") {
      blocked = "budget";
      blockedReason = "OpenAlex is out of budget";
    }
    return {
      libraryId,
      asOf: stored?.asOf ?? null,
      due,
      thresholdHours: THRESHOLD_HOURS,
      asked: seeds.length,
      cited,
      withoutDoi,
      stale: stored?.failed !== undefined,
      providers: providersOf(stored, seeds.length),
      works,
      capped: stored?.capped ?? 0,
      requests: stored?.requests ?? 0,
      budget: stored?.budget ?? budgetFor(seeds.length),
      outsideYears: all.length - works.length,
      failures: stored?.failures ?? [],
      ...(stored?.yearFrom === undefined ? {} : { yearFrom: stored.yearFrom }),
      ...(stored?.yearTo === undefined ? {} : { yearTo: stored.yearTo }),
      ...(blocked ? { blocked } : {}),
      ...(blockedReason ? { blockedReason } : {}),
      ...(stored?.failed ? { failedAt: stored.failed.ts, failedReason: stored.failed.reason } : {}),
    };
  }

  const running = new Map<string, Promise<CitationsResult>>();
  async function refreshNow(
    params: Methods["discover.citations.refresh"]["params"],
  ): Promise<CitationsResult> {
    const { libraryId } = params;
    const before = view(libraryId);
    // A person who gives a number of requests asks again although the last ones were used up.
    if (before.blocked !== undefined && !(before.blocked === "budget" && params.budget))
      return before;
    const asked = params.yearFrom === undefined && params.yearTo === undefined ? before : params;
    const years = {
      ...(asked.yearFrom === undefined ? {} : { yearFrom: asked.yearFrom }),
      ...(asked.yearTo === undefined ? {} : { yearTo: asked.yearTo }),
    };
    const key = apiKey() as string;
    const { seeds, withoutDoi } = seedsOf(libraryId);
    const budget = params.budget ?? budgetFor(seeds.length);
    const walked = await walkCiting({
      http: options.http,
      apiKey: key,
      seeds,
      budget,
      cap: DEFAULT_CAP,
    });
    // Nothing was reachable: the refusal is shown, no failure is recorded against the stored snapshot.
    if (walked.status === "refused") return view(libraryId);
    const ts = options.now().toISOString();
    const prior = load(libraryId);
    if (walked.status === "failed" && prior !== undefined) {
      store({
        ...prior,
        ...years,
        failed: {
          ts,
          reason: `${walked.detail ?? "OpenAlex failed"}, so ${walked.failures.length} DOIs were not read`,
        },
      });
    } else {
      const works = new Map<string, Set<string>>();
      // An article the walk did not read (listed in `failures`) keeps the citing works found earlier.
      const unread = new Set(walked.failures.map((failure) => failure.sourceId));
      if (prior !== undefined)
        for (const entry of prior.works) {
          const kept = entry.cites.filter((id) => unread.has(id));
          if (kept.length > 0) works.set(entry.key, new Set(kept));
        }
      for (const item of walked.found.values()) {
        // The origin an import records: this refresh of the Citations snapshot.
        const saved = saveWork(workspace, {
          ...item.work,
          reachedBy: [{ expansionId: `citations-${libraryId}-${ts}` }],
        });
        const into = works.get(saved.key) ?? new Set<string>();
        for (const id of item.seeds) into.add(id);
        works.set(saved.key, into);
      }
      store({
        libraryId,
        ...years,
        asOf: ts,
        asked: seeds.length,
        withoutDoi,
        requests: walked.requests,
        budget,
        capped: walked.capped,
        openalex: {
          status: walked.status,
          ...(walked.detail ? { detail: walked.detail } : {}),
          read: walked.read,
          failed: walked.failures.length,
        },
        failures: [...walked.failures],
        works: [...works].map(([workKey, cites]) => ({ key: workKey, cites: [...cites] })),
        seeds: Object.fromEntries(
          seeds.map((seed) => [seed.sourceId, { title: seed.title, doi: seed.doi }]),
        ),
        ...(walked.status === "failed"
          ? {
              failed: {
                ts,
                reason: `${walked.detail ?? "OpenAlex failed"}, so ${walked.failures.length} DOIs were not read`,
              },
            }
          : {}),
      });
    }
    options.changed(libraryId);
    return view(libraryId);
  }

  return {
    read: (params: Methods["discover.citations"]["params"]) =>
      domainAsync(async () => view(params.libraryId)),
    refresh(params: Methods["discover.citations.refresh"]["params"]) {
      validateYears(params);
      if (params.budget !== undefined && (params.budget < 1 || params.budget > 500))
        throw new InvalidParams("budget must be 1 to 500");
      return domainAsync(() => {
        const earlier = running.get(params.libraryId);
        if (earlier) return earlier;
        const next = refreshNow(params).finally(() => running.delete(params.libraryId));
        running.set(params.libraryId, next);
        return next;
      });
    },
  };
}
