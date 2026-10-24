/**
 * One discovery run — ADR-0008 decisions 3 and 5, ADR-0010 decision 3.
 *
 * Providers are asked one after another. Each leaves a coverage entry saying
 * what happened; a failure of one never stops the others and never reads as
 * "no results". The run is not exhaustive and says so. Payloads are returned
 * as received, to enter the library only through its ingestion path.
 */

import type { Connector, SearchOptions } from "./connector.js";
import { redact } from "./credentials.js";
import { BudgetExceededError, type HttpClient } from "./http.js";
import { formatQuery, type QueryNode } from "./query.js";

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
}): Promise<DiscoveryRun> {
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
    while (queue.length > 0 && sent.length < MAX_REQUESTS_PER_CONNECTOR) {
      const request = queue.shift() as string;
      input.signal?.throwIfAborted();
      try {
        sent.push(request);
        const authorized = connector.authorize?.(request, credentials) ?? { url: request };
        const response = await input.http.get(authorized.url, {
          ...(authorized.headers ? { headers: authorized.headers } : {}),
          ...(input.signal ? { signal: input.signal } : {}),
        });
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
          returned += connector.count(response.body) ?? 0;
          payloads.push({ provider: connector.id, request, text: response.body });
        }
        queue.push(...(connector.followUp?.(response.body, request) ?? []));
      } catch (error) {
        status = error instanceof BudgetExceededError ? "budget_exhausted" : "failed";
        if (error instanceof BudgetExceededError) sent.pop();
        detail = redact((error as Error).message, secrets);
        break;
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
