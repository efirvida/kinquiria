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

export interface Connector {
  /** Provider name; matches the library adapter's name where one exists. */
  readonly id: string;
  /** Credential names this provider needs. Empty or absent: none. Values are never recorded. */
  readonly auth?: readonly string[];
  readonly version: string;
  translate(query: QueryNode, options: SearchOptions): Translation;
  /** Records in a returned page, for the coverage record. */
  count(body: string): number | undefined;
  headers?(credentials: Readonly<Record<string, string>>): Readonly<Record<string, string>>;
}
