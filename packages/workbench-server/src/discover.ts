/**
 * The Discover view's server side, offline-first (ADR-0013 decisions 9, 19 and 20).
 *
 * Parsing and formatting are `parseQuery` and `formatQuery`; a search is the harness's
 * `searchProviders`. This build has no network grant, so the HTTP client handed to the search
 * refuses every request without sending it, and every provider says so instead of returning an
 * empty answer. A credential is read only to say whether it is set; its value never leaves.
 */

import {
  arxiv,
  BudgetExceededError,
  type Connector,
  CREDENTIAL_NAMES,
  type CredentialStore,
  crossref,
  envCredentials,
  fetchHttp,
  fileCredentials,
  formatQuery,
  type HttpClient,
  ieee,
  openalex,
  parseQuery,
  pubmed,
  resolveCredentials,
  scopus,
  semanticScholar,
  wos,
} from "@kinquiria/discovery";
import {
  coverageRecord,
  type FoundWork,
  MAX_SEARCH_LIMIT,
  PERSON_SEARCH_LIMIT,
  parseVocabularyRefs,
  type SearchContext,
  searchProvidersDetailed,
  verifyDiscoverWorks,
} from "@kinquiria/harness";
import {
  createDiscoverState,
  type DiscoverStateOptions,
  validateDiscoveryQuery,
  validateYears,
} from "./discover-state.js";
import { InvalidParams } from "./errors.js";
import type { Methods } from "./methods.js";

type Env = Readonly<Record<string, string | undefined>>;
type Parsed = Methods["discover.parse"]["result"];
type Searched = Methods["discover.search"]["result"];

const NO_GRANT = "no network grant: this build cannot reach any provider";
const OFFLINE = "offline: provider unreachable; check the network connection";

/** App entry points opt in; service construction and tests remain offline by default.
 * Only a person's explicit Discover search uses this client. Reuse discovery's fetch adapter.
 */
export function liveDiscoveryHttp(client: HttpClient = fetchHttp()): HttpClient {
  return {
    async get(url, init) {
      try {
        return await client.get(url, init);
      } catch {
        const error = new BudgetExceededError(0);
        error.message = OFFLINE;
        throw error;
      }
    },
    async getBytes(url, init) {
      try {
        if (!client.getBytes) throw new Error("bytes unavailable");
        return await client.getBytes(url, init);
      } catch {
        const error = new BudgetExceededError(0);
        error.message = OFFLINE;
        throw error;
      }
    },
  };
}

/** Thrown for every request. A `BudgetExceededError` ends a provider's attempt at once, with no retry or wait. */
class NetworkNotGranted extends BudgetExceededError {
  constructor() {
    super(0);
    this.message = NO_GRANT;
  }
}

export interface RefusingHttp extends HttpClient {
  /** Requests that left the process. Always zero. */
  readonly sent: number;
  /** Requests asked of the client and refused. */
  readonly refused: number;
}

/** An HTTP client that refuses every request without sending it, and counts what it refused. */
export function refusingHttp(): RefusingHttp {
  const state = { sent: 0, refused: 0 };
  const refuse = async (): Promise<never> => {
    state.refused++;
    throw new NetworkNotGranted();
  };
  return {
    get: refuse,
    getBytes: refuse,
    get sent() {
      return state.sent;
    },
    get refused() {
      return state.refused;
    },
  };
}

/** Whether this client can reach anybody. One that refuses everything says so, so nothing is asked of it. */
export const granted = (http: HttpClient): boolean =>
  typeof (http as Partial<RefusingHttp>).refused !== "number";

/** The connectors in the order of `DISCOVERY_PROVIDERS`, with what a person sees of each. */
const PROVIDERS: readonly { name: string; coverage: string; make: () => Connector }[] = [
  {
    name: "OpenAlex",
    coverage: "All disciplines. Fielded terms are not translated.",
    make: () => openalex(),
  },
  {
    name: "Crossref",
    coverage: "Registered DOIs. Plain terms and phrases, without NOT or fields.",
    make: () => crossref(),
  },
  {
    name: "arXiv",
    coverage: "Preprints. Dates filter on submission.",
    make: () => arxiv(),
  },
  {
    name: "Semantic Scholar",
    coverage: "All fields. Boolean text query.",
    make: () => semanticScholar(),
  },
  {
    name: "PubMed",
    coverage: "Biomedicine, through NCBI E-utilities.",
    make: () => pubmed(),
  },
  {
    name: "IEEE Xplore",
    coverage: "IEEE publications. Metadata search.",
    make: () => ieee(),
  },
  {
    name: "Scopus",
    coverage: "The Scopus index. At most 25 per request.",
    make: () => scopus(),
  },
  {
    name: "Web of Science",
    coverage: "The Web of Science index. Abstract-only terms are not expressible.",
    make: () => wos(),
  },
];

const connectors = PROVIDERS.map((provider) => provider.make());

/** Where the syntax error is, when the message or the text says. `parseQuery` reports only some offsets. */
function errorPosition(text: string, message: string): number | undefined {
  const named = /\bat (\d+)$/.exec(message);
  if (named !== null) return Number(named[1]);
  if (/unterminated quote/.test(message)) {
    let open: number | undefined;
    for (let i = 0; i < text.length; i++)
      if (text[i] === '"') open = open === undefined ? i : undefined;
    return open;
  }
  if (/missing \)|unexpected \)/.test(message)) {
    const opens: number[] = [];
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') quoted = !quoted;
      else if (quoted) continue;
      else if (c === "(") opens.push(i);
      else if (c === ")") {
        if (opens.pop() === undefined) return i;
      }
    }
    return opens[0];
  }
  if (/unexpected end/.test(message)) return text.trimEnd().length;
  if (/: empty$/.test(message)) return 0;
  return undefined;
}

const reasonOf = (detail: string | undefined, fallback: string): string =>
  detail !== undefined && detail !== "" ? detail.slice(0, 200) : fallback;

export interface DiscoverOptions extends DiscoverStateOptions {
  readonly env: Env;
  readonly credentialsPath: string;
  readonly credentials?: CredentialStore;
  readonly http: HttpClient;
  readonly now: () => Date;
}

export function createDiscoverService(options: DiscoverOptions) {
  const state = createDiscoverState(options);
  const context: SearchContext = {
    credentialsPath: options.credentialsPath,
    ...(options.credentials ? { credentials: options.credentials } : {}),
    env: options.env,
    http: options.http,
    now: options.now,
  };
  const keyStatus = () =>
    new Map(
      resolveCredentials(
        [
          { label: "environment", store: envCredentials(options.env) },
          {
            label: "file",
            store:
              options.credentials ?? fileCredentials(options.credentialsPath, { env: options.env }),
          },
        ],
        CREDENTIAL_NAMES,
      ).status.map((status) => [status.name, status.set]),
    );

  return {
    ...state,
    parse(params: { text: string }): Parsed {
      let query: ReturnType<typeof parseQuery>;
      try {
        query = parseQuery(params.text);
      } catch (error) {
        const message = error instanceof Error ? error.message : "invalid query";
        const at = errorPosition(params.text, message);
        return { ok: false, error: { message, ...(at === undefined ? {} : { at }) } };
      }
      const text = formatQuery(query);
      const formatted: Record<string, string> = {};
      const unsupported: Record<string, string> = {};
      for (const connector of connectors) {
        const translation = connector.translate(query, {});
        if (translation.status === "ok") formatted[connector.id] = text;
        else unsupported[connector.id] = translation.reason;
      }
      return {
        ok: true,
        query,
        formatted,
        ...(Object.keys(unsupported).length === 0 ? {} : { unsupported }),
      };
    },

    providers(): Methods["discover.providers"]["result"] {
      const set = keyStatus();
      return {
        providers: connectors.map((connector, index) => {
          const names = connector.auth ?? [];
          const info = PROVIDERS[index] as (typeof PROVIDERS)[number];
          return {
            id: connector.id,
            name: info.name,
            keyed: names.length > 0,
            keyState:
              names.length === 0
                ? ("not_needed" as const)
                : names.every((name) => set.get(name) === true)
                  ? ("set" as const)
                  : ("missing" as const),
            coverage: info.coverage,
          };
        }),
      };
    },

    async search(params: Methods["discover.search"]["params"]): Promise<Searched> {
      validateYears(params);
      if (params.limit !== undefined && (params.limit < 1 || params.limit > MAX_SEARCH_LIMIT))
        throw new InvalidParams(`limit must be 1 to ${MAX_SEARCH_LIMIT}`);
      const ids = validateDiscoveryQuery(params.query, params.providers);
      const cites = [...new Set(params.cites ?? [])];
      for (const ref of cites)
        if (ref.length > 500 || parseVocabularyRefs(`[[${ref}]]`).refs.length !== 1)
          throw new InvalidParams(`cites: ${ref.slice(0, 80)} names nothing of a vocabulary`);
      const operation = state.begin(params.searchId);
      const searchId = params.searchId;
      try {
        const run = await searchProvidersDetailed(
          {
            query: params.query,
            providers: ids,
            ...(params.yearFrom === undefined ? {} : { yearFrom: params.yearFrom }),
            ...(params.yearTo === undefined ? {} : { yearTo: params.yearTo }),
            // A person's search asks 100 per provider unless told otherwise; the agent's tool has its own default.
            limit: params.limit ?? PERSON_SEARCH_LIMIT,
            requestBudget: 50,
          },
          {
            ...context,
            ...(operation.signal ? { signal: operation.signal } : {}),
            ...(searchId === undefined || state.progress === undefined
              ? {}
              : {
                  onProgress: (event) =>
                    state.progress?.({
                      searchId,
                      operation: "search",
                      provider: event.provider,
                      kind: event.kind,
                      ...(event.kind === "started" ? {} : { returned: event.returned }),
                      ...(event.kind !== "started" && event.total !== undefined
                        ? { total: event.total }
                        : {}),
                      ...(event.kind === "finished" ? { status: event.status } : {}),
                    }),
                }),
          },
        ).catch((error: unknown) => {
          if (operation.signal?.aborted) throw state.cancelled();
          throw error;
        });
        const works = (id: string): FoundWork[] =>
          run.results.filter((work) => work.provider === id);
        const perProvider: Searched["perProvider"][number][] = ids.map((id) => {
          const coverage = run.coverage.find((entry) => entry.provider === id);
          const count = run.counts.find((entry) => entry.provider === id);
          const detail = coverage?.detail;
          const counted =
            count === undefined
              ? {}
              : {
                  requested: count.requested,
                  returned: count.returned,
                  kept: count.kept,
                  omitted: count.omitted,
                  ...(count.total === undefined ? {} : { total: count.total }),
                  requests: [...count.requests],
                };
          if (coverage === undefined) return { id, status: "error", reason: "no answer recorded" };
          if (coverage.status === "ok")
            return { id, status: "ok", count: works(id).length, ...counted };
          if (coverage.status === "unavailable")
            return {
              id,
              status: "inactive_no_key",
              reason: reasonOf(detail, "needs a key"),
              ...counted,
            };
          if (coverage.status === "budget_exhausted" && (detail === NO_GRANT || detail === OFFLINE))
            return { id, status: "offline", reason: detail, ...counted };
          return { id, status: "error", reason: reasonOf(detail, coverage.status), ...counted };
        });
        const reached = perProvider.some(
          (entry) => entry.status === "ok" || entry.status === "error",
        );
        if (!reached)
          return { status: "offline", perProvider, results: [], hidden: [], hits: 0, unique: 0 };
        const verified = await verifyDiscoverWorks(
          run.found.map(({ work, ...provenance }) => ({ ...work, ...provenance })),
          {
            workspace: options.projectDir,
            http: options.http,
            now: options.now,
            ...(operation.signal ? { signal: operation.signal } : {}),
          },
        );
        // A search cancelled while its DOIs were being checked records nothing.
        if (operation.signal?.aborted) throw state.cancelled();
        const stored = state.record({
          ts: options.now().toISOString(),
          origin: "person",
          rejected: verified.rejected,
          doiChecks: verified.doiChecks,
          ...(params.question === undefined ? {} : { question: params.question }),
          ...(params.expansion === undefined ? {} : { expansion: { mode: params.expansion } }),
          queries: [
            {
              query: run.query,
              ...(cites.length === 0 ? {} : { cites }),
              providers: ids,
              coverage: coverageRecord(run),
              ...(params.yearFrom === undefined ? {} : { yearFrom: params.yearFrom }),
              ...(params.yearTo === undefined ? {} : { yearTo: params.yearTo }),
              works: verified.works,
            },
          ],
        });
        return {
          status: "ok",
          perProvider,
          ...stored,
          omitted: run.omitted,
          doiChecks: verified.doiChecks,
        };
      } finally {
        operation.end();
      }
    },
  };
}
export type DiscoverService = ReturnType<typeof createDiscoverService>;
