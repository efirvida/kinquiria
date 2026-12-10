import type { QueryNode } from "./query.js";

export interface SearchOptions {
  readonly limit?: number;
  readonly yearFrom?: number;
  readonly yearTo?: number;
}

export type Translation =
  | { readonly status: "ok"; readonly requests: readonly string[] }
  /** Part of the query cannot be expressed; the connector does not approximate it. */
  | { readonly status: "unsupported_query"; readonly reason: string };

export interface AuthorizedRequest {
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
}

export interface Connector {
  /** Provider name; matches the library adapter's name where one exists. */
  readonly id: string;
  /** Credential names this provider needs. Absent or empty: none. Values are never recorded. */
  readonly auth?: readonly string[];
  /** Credential names used when present (a higher rate limit) and not required. */
  readonly optionalAuth?: readonly string[];
  readonly version: string;
  /**
   * Date (YYYY-MM-DD) of a run against the live service that the repository records (odd/tasks).
   * Absent: only recorded-response tests exist, and the coverage entry says "not verified live".
   */
  readonly verifiedLive?: string;
  /** Least time between two of this provider's requests, from its published rate limit. */
  readonly minIntervalMs?: number;
  translate(query: QueryNode, options: SearchOptions): Translation;
  /** Records in a returned page, for the coverage record. */
  count(body: string): number | undefined;
  /**
   * How many records match in all, when the response states it (OpenAlex `meta.count`, and so on).
   * Absent or undefined when the provider does not say; never a guess and never 0 for "unknown".
   */
  total?(body: string, request: string): number | undefined;
  /**
   * Cut a kept payload to at most max records, still valid for the library adapter.
   * Applied after the fact: the request still transferred the larger answer.
   */
  truncate?(body: string, max: number): string;
  /**
   * Add the credential to a request: a header, or a query parameter that exists only on the wire.
   * The URL a connector returns from `translate` never carries a secret; that is what is recorded.
   */
  authorize?(url: string, credentials: Readonly<Record<string, string>>): AuthorizedRequest;
  /** Further requests a response calls for (for example PubMed's summary after its search). */
  followUp?(body: string, request: string): readonly string[] | undefined;
  /**
   * The next page of the same search, or undefined when there is none (a short page, no token).
   * The run asks for it only while fewer records than requested were returned.
   */
  nextPage?(
    body: string,
    request: string,
    context?: { readonly wanted: number },
  ): string | undefined;
  /** False for a request whose response is only a step and not a payload to ingest. Default true. */
  keep?(request: string): boolean;
}
