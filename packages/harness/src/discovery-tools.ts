/**
 * Pi-facing discovery: set provider credentials, run a bounded multi-provider search.
 *
 * A credential value is typed by a person into a dialog and goes straight to the credentials
 * file; it is never a tool argument, a tool result, a log line or part of the model's context.
 * A search needs an explicit request budget, records which providers answered, and returns
 * summaries, not raw payloads, unless asked to keep the run in the workspace.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  arxiv,
  budgeted,
  type Connector,
  CREDENTIAL_NAMES,
  type CredentialStatus,
  type CredentialStore,
  crossref,
  type DiscoveryProgress,
  envCredentials,
  fetchHttp,
  fileCredentials,
  formatQuery,
  type HttpClient,
  ieee,
  openalex,
  type ProviderCoverage,
  parseQuery,
  pubmed,
  resolveCredentials,
  runDiscovery,
  scopus,
  semanticScholar,
  validateCredentialName,
  validateCredentialValue,
  wos,
} from "@kinquiria/discovery";
import {
  type ImportFormat,
  type IngestedEntry,
  ingestProviderAtom,
  ingestProviderJson,
  ingestProviderXml,
  type ProviderName,
} from "@kinquiria/library";
import type { RunQuery } from "./discover-store.js";
import { workspacePath } from "./pdf.js";

type Env = Readonly<Record<string, string | undefined>>;

export interface DialogUi {
  readonly hasUI: boolean;
  input(title: string, placeholder?: string): Promise<string | undefined>;
}

export interface CredentialContext {
  readonly credentialsPath: string;
  readonly env: Env;
  readonly ui: DialogUi;
}

export const CREDENTIAL_ACTIONS = ["status", "set", "clear"] as const;

function statusOf(context: Pick<CredentialContext, "credentialsPath" | "env">): CredentialStatus[] {
  return resolveCredentials(
    [
      { label: "environment", store: envCredentials(context.env) },
      { label: "file", store: fileCredentials(context.credentialsPath) },
    ],
    CREDENTIAL_NAMES,
  ).status;
}

/** Report, set or clear provider credentials. Values are never returned. */
export async function credentialAction(
  request: { readonly action: (typeof CREDENTIAL_ACTIONS)[number]; readonly name?: string },
  context: CredentialContext,
): Promise<{ action: string; name?: string; status: CredentialStatus[]; note?: string }> {
  if (request.action === "status") return { action: "status", status: statusOf(context) };
  const name = validateCredentialName(request.name ?? "");
  const store = fileCredentials(context.credentialsPath);
  if (request.action === "clear") {
    store.clear(name);
    return { action: "clear", name, status: statusOf(context) };
  }
  if (!context.ui.hasUI) {
    throw new Error(
      `setting a credential needs an interactive session so a person can type it; otherwise set the environment variable ${name}`,
    );
  }
  // Pi 1.11.0's dialogs have no masked input (#158), so say so before the person types.
  const answer = await context.ui.input(
    `${name}: the value you type will be visible on screen (it is not sent to the model). To keep it off screen, cancel and set the environment variable ${name} instead.`,
    "paste the key",
  );
  if (answer === undefined || answer === "")
    throw new Error("credential entry cancelled; nothing was stored");
  store.set(name, validateCredentialValue(answer.trim()));
  const overridden = envCredentials(context.env).get(name) !== undefined;
  return {
    action: "set",
    name,
    status: statusOf(context),
    ...(overridden
      ? {
          note: `the environment variable ${name} is also set and takes precedence over the stored value`,
        }
      : {}),
  };
}

/** The coverage of one query as a run keeps it: what each provider answered, was asked and left out. */
export function coverageRecord(
  result: Pick<Awaited<ReturnType<typeof searchProvidersDetailed>>, "coverage" | "counts">,
): RunQuery["coverage"] {
  return result.coverage.map((coverage) => {
    const count = result.counts.find((entry) => entry.provider === coverage.provider);
    return {
      provider: coverage.provider,
      status: coverage.status,
      connector: coverage.connector,
      liveCheck: coverage.liveCheck,
      ...(count === undefined
        ? {}
        : {
            requested: count.requested,
            returned: count.returned,
            kept: count.kept,
            omitted: count.omitted,
          }),
      ...(coverage.total === undefined ? {} : { total: coverage.total }),
      requests: coverage.requests,
      ...(coverage.detail === undefined ? {} : { detail: coverage.detail }),
    };
  });
}

const FACTORIES: Readonly<Record<string, (mailto: string | undefined) => Connector>> = {
  openalex: (mailto) => openalex(mailto ? { mailto } : {}),
  crossref: (mailto) => crossref(mailto ? { mailto } : {}),
  arxiv: () => arxiv(),
  semanticscholar: () => semanticScholar(),
  pubmed: () => pubmed(),
  ieee: () => ieee(),
  scopus: () => scopus(),
  wos: () => wos(),
};

export const DISCOVERY_PROVIDERS = Object.keys(FACTORIES);

export interface SearchRequest {
  readonly query: string;
  readonly providers?: readonly string[];
  readonly limit?: number;
  readonly yearFrom?: number;
  readonly yearTo?: number;
  /** Most HTTP requests the whole search may make, 1 to 50. */
  readonly requestBudget: number;
  readonly workspace?: string;
  readonly savePath?: string;
}

export interface SearchContext {
  readonly credentialsPath: string;
  /** A host-owned user credential store; never serialized or handed to a model. */
  readonly credentials?: CredentialStore;
  readonly env: Env;
  readonly http?: HttpClient;
  readonly now?: () => Date;
  /** Told per provider while the search works. A listener that throws is ignored. */
  readonly onProgress?: (event: DiscoveryProgress) => void;
  /** Aborts every provider; the search then rejects. */
  readonly signal?: AbortSignal;
}

/** The keys of the providers, for the requests of this process: never returned to a model. */
export const providerCredentials = (
  context: Pick<SearchContext, "credentials" | "credentialsPath" | "env">,
): Readonly<Record<string, string>> =>
  resolveCredentials(
    context.credentials
      ? [{ label: "user", store: context.credentials }]
      : [
          { label: "environment", store: envCredentials(context.env) },
          {
            label: "file",
            store: fileCredentials(context.credentialsPath, { env: context.env }),
          },
        ],
    CREDENTIAL_NAMES,
  ).values;

/** What one provider was asked for and what became of it: nothing is dropped without a count. */
export interface ProviderCount {
  readonly provider: string;
  readonly connector: string;
  readonly status: string;
  /** What the search asked this provider for. */
  readonly requested: number;
  /** Records the provider sent and the library could read. */
  readonly returned: number;
  /** Records kept as results. */
  readonly kept: number;
  /** `returned` minus `kept`. */
  readonly omitted: number;
  /** Records that match in all, when the provider states it. Absent when it does not. */
  readonly total?: number;
  /** The requests sent, keys redacted: the query each provider received. */
  readonly requests: readonly string[];
  readonly detail?: string;
}

export interface FoundWork {
  readonly provider: string;
  readonly title?: string;
  readonly authors?: readonly string[];
  readonly year?: string;
  readonly doi?: string;
  readonly arxiv?: string;
  readonly providerId?: string;
  readonly venue?: string;
}

export interface DetailedFoundWork {
  readonly work: FoundWork & { readonly abstract?: string };
  readonly entry: IngestedEntry;
  readonly format: ImportFormat;
  readonly adapterVersion: string;
  readonly payloadHash: string;
  readonly provider: string;
}

/** Most rows `discovery_search` returns per provider; a person's search asks `PERSON_SEARCH_LIMIT` by default. */
export const SEARCH_RESULT_LIMIT = 100;
/** What a person's search asks each provider for when it says nothing else. */
export const PERSON_SEARCH_LIMIT = 100;
/** The most a search may ask of one provider. */
export const MAX_SEARCH_LIMIT = 500;

/** The model-facing search never exposes ingestion entries or abstracts. */
export async function searchProviders(request: SearchRequest, context: SearchContext) {
  const { found: _found, ...summary } = await searchProvidersDetailed(request, context);
  return summary;
}

/** Keep what each provider was asked for (`limit`, default 25, at most 500): no share is cut because other
 * providers were asked too, and every row left out is counted in `omitted` and in `counts`.
 * Detailed hits retain the provider entry for later screening and ordinary library admission.
 */
export async function searchProvidersDetailed(
  request: SearchRequest,
  context: SearchContext,
): Promise<{
  query: string;
  startedAt: string;
  coverage: readonly ProviderCoverage[];
  counts: readonly ProviderCount[];
  results: readonly FoundWork[];
  found: DetailedFoundWork[];
  omitted: number;
  problems: readonly string[];
  exhaustive: false;
  saved?: string;
}> {
  if (
    !Number.isInteger(request.requestBudget) ||
    request.requestBudget < 1 ||
    request.requestBudget > 50
  ) {
    throw new Error("requestBudget must be an integer from 1 to 50");
  }
  if (
    request.limit !== undefined &&
    (!Number.isInteger(request.limit) || request.limit < 1 || request.limit > MAX_SEARCH_LIMIT)
  )
    throw new Error(`limit must be an integer from 1 to ${MAX_SEARCH_LIMIT}`);
  const wanted = request.limit ?? 25;
  const query = parseQuery(request.query);
  const ids = request.providers ?? DISCOVERY_PROVIDERS;
  for (const id of ids) if (FACTORIES[id] === undefined) throw new Error(`unknown provider: ${id}`);
  if (request.savePath !== undefined && request.workspace === undefined)
    throw new Error("workspace is required with savePath");
  const savePath =
    request.savePath === undefined
      ? undefined
      : workspacePath(request.workspace as string, request.savePath);

  const mailto = context.env.KINQUIRIA_MAILTO;
  const values = providerCredentials(context);
  const run = await runDiscovery({
    query,
    connectors: ids.map((id) => (FACTORIES[id] as (m: string | undefined) => Connector)(mailto)),
    http: budgeted(
      context.http ?? fetchHttp({ userAgent: "kinquiria research harness" }),
      request.requestBudget,
    ),
    options: {
      limit: wanted,
      ...(request.yearFrom === undefined ? {} : { yearFrom: request.yearFrom }),
      ...(request.yearTo === undefined ? {} : { yearTo: request.yearTo }),
    },
    credentials: values,
    ...(context.now ? { now: context.now } : {}),
    ...(context.signal ? { signal: context.signal } : {}),
    ...(context.onProgress ? { onProgress: context.onProgress } : {}),
  });

  const works: FoundWork[] = [];
  const found: DetailedFoundWork[] = [];
  const problems: string[] = [];
  const providerCounts = new Map<string, number>();
  const returnedBy = new Map<string, number>();
  let total = 0;
  const payloads = ids.flatMap((id) => run.payloads.filter((payload) => payload.provider === id));
  for (const payload of payloads) {
    const options = { provider: payload.provider as ProviderName };
    const ingested =
      payload.provider === "arxiv"
        ? ingestProviderAtom(payload.text, options)
        : payload.provider === "pubmed"
          ? ingestProviderXml(payload.text, options)
          : ingestProviderJson(payload.text, options);
    problems.push(...ingested.problems.map((problem) => `${payload.provider}: ${problem}`));
    total += ingested.entries.length;
    returnedBy.set(
      payload.provider,
      (returnedBy.get(payload.provider) ?? 0) + ingested.entries.length,
    );
    for (const entry of ingested.entries) {
      const count = providerCounts.get(payload.provider) ?? 0;
      if (count >= wanted) break;
      providerCounts.set(payload.provider, count + 1);
      const f = entry.fields;
      const work: FoundWork = {
        provider: payload.provider,
        ...(f.title === undefined ? {} : { title: f.title }),
        ...(f.authors === undefined ? {} : { authors: f.authors }),
        ...(f.year === undefined ? {} : { year: f.year }),
        ...(f.doi === undefined ? {} : { doi: f.doi }),
        ...(f.arxiv === undefined ? {} : { arxiv: f.arxiv }),
        ...(f.providerId === undefined ? {} : { providerId: f.providerId }),
        ...(f.container === undefined ? {} : { venue: f.container }),
      };
      works.push(work);
      found.push({
        work: { ...work, ...(f.abstract === undefined ? {} : { abstract: f.abstract }) },
        entry,
        format: ingested.format,
        adapterVersion: ingested.adapterVersion,
        payloadHash: ingested.payloadHash,
        provider: payload.provider,
      });
    }
  }

  if (savePath !== undefined) {
    mkdirSync(dirname(savePath), { recursive: true });
    writeFileSync(savePath, `${JSON.stringify({ ...run, query: formatQuery(query) }, null, 2)}\n`);
  }
  return {
    query: run.query,
    startedAt: run.startedAt,
    coverage: run.coverage,
    counts: ids.map((id): ProviderCount => {
      const coverage = run.coverage.find((entry) => entry.provider === id);
      const returned = returnedBy.get(id) ?? 0;
      const kept = providerCounts.get(id) ?? 0;
      return {
        provider: id,
        connector: coverage?.connector ?? "",
        status: coverage?.status ?? "error",
        requested: wanted,
        returned,
        kept,
        omitted: returned - kept,
        ...(coverage?.total === undefined ? {} : { total: coverage.total }),
        requests: coverage?.requests ?? [],
        ...(coverage?.detail === undefined ? {} : { detail: coverage.detail }),
      };
    }),
    results: works,
    found,
    omitted: total - works.length,
    problems,
    exhaustive: false,
    ...(savePath === undefined ? {} : { saved: request.savePath as string }),
  };
}
