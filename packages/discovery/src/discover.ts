/**
 * One discovery run — ADR-0008 decisions 3 and 5, ADR-0010 decision 3.
 *
 * Providers are asked concurrently (they are different hosts; each is spaced by its own interval,
 * shared across runs, see `host-limit.ts`). Each leaves a coverage entry saying
 * what happened; a failure of one never stops the others and never reads as
 * "no results". The run is not exhaustive and says so. Payloads are returned
 * as received, or truncated by the connector to the requested record cap,
 * to enter the library only through its ingestion path.
 */

import type { Connector, SearchOptions } from "./connector.js";
import { redact } from "./credentials.js";
import { spaceRequest } from "./host-limit.js";
import { BudgetExceededError, type HttpClient, type HttpResponse } from "./http.js";
import { formatQuery, type QueryNode } from "./query.js";

/** Time the run reads and waits on; tests replace it so no test sleeps. */
export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** Attempts per request: the first plus three retries. */
const MAX_ATTEMPTS = 4;
const BACKOFF_BASE_MS = 1000;
const BACKOFF_CAP_MS = 30_000;
const RETRYABLE = new Set([429, 502, 503, 504]);

/** `Retry-After` is seconds or an HTTP date; a date is read against the run's clock. */
function waitFor(response: HttpResponse | undefined, attempt: number, now: number): number {
  const backoff = Math.min(BACKOFF_BASE_MS * 2 ** attempt, BACKOFF_CAP_MS);
  const header = response?.headers["retry-after"]?.trim();
  if (header === undefined || header === "") return backoff;
  const seconds = Number(header);
  if (Number.isFinite(seconds))
    return seconds > 0 ? Math.min(seconds * 1000, BACKOFF_CAP_MS) : backoff;
  const date = Date.parse(header);
  if (Number.isNaN(date)) return backoff;
  return date - now > 0 ? Math.min(date - now, BACKOFF_CAP_MS) : backoff;
}

/** The most records one run asks of one provider. */
const MAX_WANTED = 500;

/** Steps one connector may take in one run, including follow-ups. */
const MAX_REQUESTS_PER_CONNECTOR = 6;

export type CoverageStatus =
  | "ok"
  | "failed"
  | "rate_limited"
  | "unsupported_query"
  | "unavailable"
  | "budget_exhausted";

/** Whether the connector was ever run against the live service (ADR-0008 amendment, ADR-0047). */
export type LiveCheck =
  | { readonly status: "not_verified_live" }
  | { readonly status: "verified_live"; readonly date: string };

export interface ProviderCoverage {
  readonly provider: string;
  readonly connector: string;
  /** Never absent: a person must not read an unverified provider's empty answer as "nothing exists". */
  readonly liveCheck: LiveCheck;
  readonly status: CoverageStatus;
  /** Records kept so far, whatever the status: also when a later page failed or was rate limited. */
  readonly returned?: number;
  /** Records that match in all, when the provider states it. Absent when it does not. */
  readonly total?: number;
  readonly requests: readonly string[];
  readonly detail?: string;
}

export interface DiscoveryPayload {
  readonly provider: string;
  readonly request: string;
  readonly text: string;
}

export interface DiscoveryRun {
  readonly startedAt: string;
  readonly query: string;
  readonly options: SearchOptions;
  readonly coverage: readonly ProviderCoverage[];
  readonly payloads: readonly DiscoveryPayload[];
  /** Always false: a search is a sample of what providers index. */
  readonly exhaustive: false;
}

/** What a run tells a listener while it works, per provider. */
export type DiscoveryProgress =
  | { readonly kind: "started"; readonly provider: string }
  | {
      readonly kind: "page";
      readonly provider: string;
      readonly returned: number;
      readonly total?: number;
    }
  | {
      readonly kind: "finished";
      readonly provider: string;
      readonly status: CoverageStatus;
      readonly returned: number;
      readonly total?: number;
    };

export async function runDiscovery(input: {
  readonly query: QueryNode;
  readonly connectors: readonly Connector[];
  readonly http: HttpClient;
  readonly options?: SearchOptions;
  readonly credentials?: Readonly<Record<string, string>>;
  readonly now?: () => Date;
  readonly signal?: AbortSignal;
  readonly clock?: Clock;
  readonly onProgress?: (event: DiscoveryProgress) => void;
}): Promise<DiscoveryRun> {
  const clock = input.clock ?? realClock;
  const wanted = Math.min(input.options?.limit ?? 25, MAX_WANTED);
  const options = input.options ?? {};
  const credentials = input.credentials ?? {};
  const base = (connector: Connector) => ({
    provider: connector.id,
    connector: connector.version,
    liveCheck: (connector.verifiedLive === undefined
      ? { status: "not_verified_live" }
      : { status: "verified_live", date: connector.verifiedLive }) as LiveCheck,
  });
  // A listener that throws never breaks the search it watches.
  const tell = (event: DiscoveryProgress) => {
    try {
      input.onProgress?.(event);
    } catch {
      /* ignored on purpose */
    }
  };

  const runOne = async (
    connector: Connector,
  ): Promise<{ coverage: ProviderCoverage; payloads: DiscoveryPayload[] }> => {
    const payloads: DiscoveryPayload[] = [];
    tell({ kind: "started", provider: connector.id });
    const finish = (coverage: ProviderCoverage) => {
      tell({
        kind: "finished",
        provider: connector.id,
        status: coverage.status,
        returned: coverage.returned ?? 0,
        ...(coverage.total !== undefined ? { total: coverage.total } : {}),
      });
      return { coverage, payloads };
    };
    const missing = (connector.auth ?? []).filter((name) => !credentials[name]);
    if (missing.length > 0) {
      return finish({
        ...base(connector),
        status: "unavailable",
        returned: 0,
        requests: [],
        detail: `missing credentials: ${missing.join(", ")}`,
      });
    }
    const translation = connector.translate(input.query, options);
    if (translation.status === "unsupported_query") {
      return finish({
        ...base(connector),
        status: "unsupported_query",
        returned: 0,
        requests: [],
        detail: translation.reason,
      });
    }
    // Only the values this connector may use are ever near a request or an error message.
    const secrets = [...(connector.auth ?? []), ...(connector.optionalAuth ?? [])]
      .map((name) => credentials[name])
      .filter((v): v is string => !!v);
    let returned = 0;
    let total: number | undefined;
    let status: CoverageStatus = "ok";
    let detail: string | undefined;
    const sent: string[] = [];
    const queue = [...translation.requests];
    const nextPages = new Set<string>();
    while (queue.length > 0 && sent.length < MAX_REQUESTS_PER_CONNECTOR) {
      const request = queue.shift() as string;
      // The other parts of the search may have brought enough since this page was queued.
      if (returned >= wanted && nextPages.has(request)) continue;
      sent.push(request);
      const authorized = connector.authorize?.(request, credentials) ?? { url: request };
      let response: HttpResponse | undefined;
      let failure: Error | undefined;
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        input.signal?.throwIfAborted();
        await spaceRequest(clock, authorized.url, connector.minIntervalMs, input.signal);
        try {
          response = await input.http.get(authorized.url, {
            ...(authorized.headers ? { headers: authorized.headers } : {}),
            ...(input.signal ? { signal: input.signal } : {}),
          });
          failure = undefined;
          if (!RETRYABLE.has(response.status)) break;
        } catch (error) {
          if (error instanceof BudgetExceededError) {
            failure = error;
            break;
          }
          input.signal?.throwIfAborted();
          failure = error as Error;
          response = undefined;
        }
        if (attempt < MAX_ATTEMPTS - 1) await clock.sleep(waitFor(response, attempt, clock.now()));
      }
      if (failure instanceof BudgetExceededError) {
        status = "budget_exhausted";
        sent.pop();
        detail = failure.message;
        break;
      }
      if (failure !== undefined || response === undefined) {
        status = "failed";
        detail = redact((failure as Error).message, secrets);
        break;
      }
      if (response.status === 429) {
        status = "rate_limited";
        const after = response.headers["retry-after"];
        detail = `HTTP 429${after ? `, retry after ${after}${/^\d+$/.test(after.trim()) ? "s" : ""}` : ""}`;
        break;
      }
      if (response.status < 200 || response.status >= 300) {
        status = "failed";
        detail = `HTTP ${response.status}`;
        break;
      }
      // A search asked in parts has no total: the parts share works, and their sum would be a guess.
      if (translation.requests.length === 1)
        total = connector.total?.(response.body, request) ?? total;
      if (connector.keep?.(request) ?? true) {
        let text = response.body;
        let count = connector.count(text) ?? 0;
        if (returned + count > wanted && connector.truncate !== undefined) {
          count = Math.max(0, wanted - returned);
          text = connector.truncate(text, count);
        }
        returned += count;
        payloads.push({ provider: connector.id, request, text });
        tell({
          kind: "page",
          provider: connector.id,
          returned,
          ...(total !== undefined ? { total } : {}),
        });
      }
      queue.push(...(connector.followUp?.(response.body, request) ?? []));
      if (returned < wanted) {
        const next = connector.nextPage?.(response.body, request, { wanted });
        if (next !== undefined) {
          queue.push(next);
          nextPages.add(next);
        }
      }
    }
    return finish({
      ...base(connector),
      status,
      returned,
      ...(total !== undefined ? { total } : {}),
      requests: sent,
      ...(detail ? { detail } : {}),
    });
  };

  // Every provider is asked at once. An abort or a programming error is raised only after the
  // others have stopped, so no request is left running behind a rejected search.
  const settled = await Promise.allSettled(input.connectors.map(runOne));
  const coverage: ProviderCoverage[] = [];
  const payloads: DiscoveryPayload[] = [];
  for (const result of settled) {
    if (result.status === "rejected") throw result.reason;
    coverage.push(result.value.coverage);
    payloads.push(...result.value.payloads);
  }

  return {
    startedAt: (input.now ?? (() => new Date()))().toISOString(),
    query: formatQuery(input.query),
    options,
    coverage,
    payloads,
    exhaustive: false,
  };
}
