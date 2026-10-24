/**
 * One discovery run — ADR-0008 decisions 3 and 5, ADR-0010 decision 3.
 *
 * Providers are asked one after another. Each leaves a coverage entry saying
 * what happened; a failure of one never stops the others and never reads as
 * "no results". The run is not exhaustive and says so. Payloads are returned
 * as received, or truncated by the connector to the requested record cap,
 * to enter the library only through its ingestion path.
 */

import type { Connector, SearchOptions } from "./connector.js";
import { redact } from "./credentials.js";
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

function waitFor(response: HttpResponse | undefined, attempt: number): number {
  const asked = Number(response?.headers["retry-after"]);
  const backoff = Math.min(BACKOFF_BASE_MS * 2 ** attempt, BACKOFF_CAP_MS);
  return Number.isFinite(asked) && asked > 0 ? Math.min(asked * 1000, BACKOFF_CAP_MS) : backoff;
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

export interface ProviderCoverage {
  readonly provider: string;
  readonly connector: string;
  readonly status: CoverageStatus;
  readonly returned?: number;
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

export async function runDiscovery(input: {
  readonly query: QueryNode;
  readonly connectors: readonly Connector[];
  readonly http: HttpClient;
  readonly options?: SearchOptions;
  readonly credentials?: Readonly<Record<string, string>>;
  readonly now?: () => Date;
  readonly signal?: AbortSignal;
  readonly clock?: Clock;
}): Promise<DiscoveryRun> {
  const clock = input.clock ?? realClock;
  const wanted = Math.min(input.options?.limit ?? 25, MAX_WANTED);
  const options = input.options ?? {};
  const credentials = input.credentials ?? {};
  const coverage: ProviderCoverage[] = [];
  const payloads: DiscoveryPayload[] = [];
  const base = (connector: Connector) => ({ provider: connector.id, connector: connector.version });

  for (const connector of input.connectors) {
    const missing = (connector.auth ?? []).filter((name) => !credentials[name]);
    if (missing.length > 0) {
      coverage.push({
        ...base(connector),
        status: "unavailable",
        requests: [],
        detail: `missing credentials: ${missing.join(", ")}`,
      });
      continue;
    }
    const translation = connector.translate(input.query, options);
    if (translation.status === "unsupported_query") {
      coverage.push({
        ...base(connector),
        status: "unsupported_query",
        requests: [],
        detail: translation.reason,
      });
      continue;
    }
    // Only the values this connector may use are ever near a request or an error message.
    const secrets = [...(connector.auth ?? []), ...(connector.optionalAuth ?? [])]
      .map((name) => credentials[name])
      .filter((v): v is string => !!v);
    let returned = 0;
    let status: CoverageStatus = "ok";
    let detail: string | undefined;
    const sent: string[] = [];
    const queue = [...translation.requests];
    let lastSent: number | undefined;
    while (queue.length > 0 && sent.length < MAX_REQUESTS_PER_CONNECTOR) {
      const request = queue.shift() as string;
      sent.push(request);
      const authorized = connector.authorize?.(request, credentials) ?? { url: request };
      let response: HttpResponse | undefined;
      let failure: Error | undefined;
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        input.signal?.throwIfAborted();
        if (lastSent !== undefined && connector.minIntervalMs !== undefined) {
          const wait = connector.minIntervalMs - (clock.now() - lastSent);
          if (wait > 0) await clock.sleep(wait);
        }
        try {
          lastSent = clock.now();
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
          failure = error as Error;
          response = undefined;
        }
        if (attempt < MAX_ATTEMPTS - 1) await clock.sleep(waitFor(response, attempt));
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
        detail = `HTTP 429${response.headers["retry-after"] ? `, retry after ${response.headers["retry-after"]}s` : ""}`;
        break;
      }
      if (response.status < 200 || response.status >= 300) {
        status = "failed";
        detail = `HTTP ${response.status}`;
        break;
      }
      if (connector.keep?.(request) ?? true) {
        let text = response.body;
        let count = connector.count(text) ?? 0;
        if (returned + count > wanted && connector.truncate !== undefined) {
          count = Math.max(0, wanted - returned);
          text = connector.truncate(text, count);
        }
        returned += count;
        payloads.push({ provider: connector.id, request, text });
      }
      queue.push(...(connector.followUp?.(response.body, request) ?? []));
      if (returned < wanted) {
        const next = connector.nextPage?.(response.body, request);
        if (next !== undefined) queue.push(next);
      }
    }
    coverage.push({
      ...base(connector),
      status,
      ...(status === "ok" ? { returned } : {}),
      requests: sent,
      ...(detail ? { detail } : {}),
    });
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
