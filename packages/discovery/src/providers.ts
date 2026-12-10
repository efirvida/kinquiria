import type { Connector, SearchOptions } from "./connector.js";
import { nextPageUrl } from "./paging.js";
import { formatQuery, type QueryNode, walk } from "./query.js";

const limitOf = (options: SearchOptions, fallback = 25) =>
  Math.max(1, Math.min(options.limit ?? fallback, 200));

function jsonCount(
  body: string,
  pick: (value: Record<string, unknown>) => unknown,
): number | undefined {
  try {
    const items = pick(JSON.parse(body) as Record<string, unknown>);
    return Array.isArray(items) ? items.length : undefined;
  } catch {
    return undefined;
  }
}

/** A number a provider states, or undefined: a missing or unreadable field is "not stated", never 0. */
export function statedTotal(
  body: string,
  pick: (value: Record<string, unknown>) => unknown,
): number | undefined {
  try {
    const raw = pick(JSON.parse(body) as Record<string, unknown>);
    const n = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
    return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : undefined;
  } catch {
    return undefined;
  }
}

const OPENALEX_FILTER = {
  title: "title.search",
  abstract: "abstract.search",
  author: "raw_author_name.search",
} as const;

/** The text of a query part without its field prefixes: the field is named by the filter instead. */
function bare(node: QueryNode): string {
  switch (node.kind) {
    case "term":
      return node.value;
    case "phrase":
      return `"${node.value}"`;
    case "not":
      return `NOT ${bare(node.item)}`;
    case "and":
      return `(${node.items.map(bare).join(" AND ")})`;
    case "or":
      return `(${node.items.map(bare).join(" OR ")})`;
  }
}

type Unit = { readonly filter: string; readonly node: QueryNode } | { readonly node: QueryNode };

/**
 * Split a query into the filters and the free-text `search` OpenAlex needs, or say why it cannot.
 * An AND of parts: a part whose terms all carry one field becomes that field's `.search` filter
 * (filters are ANDed by commas, and one filter cannot OR across fields); a part with no field goes
 * to `search`. `title:x OR abstract:x` (the same value) is OpenAlex's `title_and_abstract.search`.
 * Filter names checked against help.openalex.org/api/searching on 2026-12-08: the `.search` filter
 * form is marked legacy there but supported, and `raw_author_name.search` has no other form.
 */
function openalexParts(
  query: QueryNode,
): { filters: string[]; free: QueryNode[] } | { reason: string } {
  const parts: QueryNode[] = [];
  const flatten = (node: QueryNode) =>
    node.kind === "and" ? node.items.forEach(flatten) : parts.push(node);
  flatten(query);
  const grouped = new Map<string, QueryNode[]>();
  const free: QueryNode[] = [];
  for (const part of parts) {
    const unit = unitOf(part);
    if ("reason" in unit) return unit;
    if ("filter" in unit)
      grouped.set(unit.filter, [...(grouped.get(unit.filter) ?? []), unit.node]);
    else free.push(unit.node);
  }
  const filters: string[] = [];
  for (const [name, nodes] of grouped) {
    const value =
      nodes.length === 1 ? bare(nodes[0] as QueryNode) : bare({ kind: "and", items: nodes });
    if (/[,|]/.test(value)) {
      return {
        reason: `openalex connector cannot put a comma or | inside a fielded term (${name}:${value})`,
      };
    }
    filters.push(`${name}:${value}`);
  }
  return { filters, free };
}

function unitOf(node: QueryNode): Unit | { reason: string } {
  const leaves = [...walk(node)].filter(
    (n): n is Extract<QueryNode, { kind: "term" | "phrase" }> =>
      n.kind === "term" || n.kind === "phrase",
  );
  const fields = new Set(leaves.map((leaf) => leaf.field));
  if (fields.size === 1 && fields.has(undefined)) return { node };
  if (fields.size === 1) {
    const field = [...fields][0] as keyof typeof OPENALEX_FILTER;
    if (node.kind === "not")
      return {
        reason: `openalex connector cannot express a negated fielded term (NOT ${field}:...) on its own`,
      };
    return { filter: OPENALEX_FILTER[field], node };
  }
  if (
    node.kind === "or" &&
    node.items.every((item) => item.kind === "term" || item.kind === "phrase") &&
    fields.size === 2 &&
    fields.has("title") &&
    fields.has("abstract") &&
    new Set(leaves.map((l) => `${l.kind}:${l.value}`)).size === 1
  ) {
    return { filter: "title_and_abstract.search", node: leaves[0] as QueryNode };
  }
  const names = [...fields].map((f) => f ?? "unfielded");
  return {
    reason: `openalex connector cannot express fields ${names.join(" and ")} inside one group (${node.kind.toUpperCase()}): a filter cannot OR across fields`,
  };
}

/**
 * OpenAlex: its `search` takes quoted phrases, AND, OR, NOT and parentheses. Fielded terms become
 * `title.search`, `abstract.search`, `raw_author_name.search` filters when the whole query can be
 * said that way; otherwise the query is refused, naming the construct.
 */
export function openalex(options: { readonly mailto?: string } = {}): Connector {
  return {
    id: "openalex",
    version: "openalex-connector@1",
    verifiedLive: "2026-10-24",
    minIntervalMs: 150,
    optionalAuth: ["OPENALEX_API_KEY"],
    translate(query, search) {
      const fielded = [...walk(query)].some((node) => "field" in node && node.field !== undefined);
      let filters: string[] = [];
      let free: string | undefined = formatQuery(query);
      if (fielded) {
        const parts = openalexParts(query);
        if ("reason" in parts) return { status: "unsupported_query", reason: parts.reason };
        filters = parts.filters;
        free =
          parts.free.length === 0
            ? undefined
            : formatQuery(
                parts.free.length === 1
                  ? (parts.free[0] as QueryNode)
                  : { kind: "and", items: parts.free },
              );
      }
      const url = new URL("https://api.openalex.org/works");
      if (free !== undefined) url.searchParams.set("search", free);
      if (search.yearFrom !== undefined || search.yearTo !== undefined)
        filters.push(`publication_year:${search.yearFrom ?? ""}-${search.yearTo ?? ""}`);
      if (filters.length > 0) url.searchParams.set("filter", filters.join(","));
      url.searchParams.set("per-page", String(limitOf(search)));
      if (options.mailto !== undefined) url.searchParams.set("mailto", options.mailto);
      return { status: "ok", requests: [url.toString()] };
    },
    nextPage: (body, request) =>
      nextPageUrl(
        jsonCount(body, (value) => value.results),
        request,
        { param: "page", sizeParam: "per-page", first: 1, kind: "page" },
      ),
    count: (body) => jsonCount(body, (value) => value.results),
    total: (body) =>
      statedTotal(body, (value) => (value.meta as Record<string, unknown> | undefined)?.count),
    authorize(url, credentials) {
      if (!credentials.OPENALEX_API_KEY) return { url };
      const signed = new URL(url);
      signed.searchParams.set("api_key", credentials.OPENALEX_API_KEY);
      return { url: signed.toString() };
    },
  };
}

function conjunction(node: QueryNode): QueryNode[] | undefined {
  if (node.kind === "term" || node.kind === "phrase")
    return node.field === undefined ? [node] : undefined;
  if (node.kind !== "and") return undefined;
  const parts: QueryNode[] = [];
  for (const item of node.items) {
    const inner = conjunction(item);
    if (inner === undefined) return undefined;
    parts.push(...inner);
  }
  return parts;
}

/** Crossref: a free-text bibliographic query, so only an AND of plain terms and phrases is expressible. */
export function crossref(options: { readonly mailto?: string } = {}): Connector {
  return {
    id: "crossref",
    version: "crossref-connector@1",
    verifiedLive: "2026-10-24",
    minIntervalMs: 100,
    translate(query, search) {
      const parts = conjunction(query);
      if (parts === undefined) {
        return {
          status: "unsupported_query",
          reason: "crossref connector expresses only AND of plain terms and phrases",
        };
      }
      const url = new URL("https://api.crossref.org/works");
      url.searchParams.set(
        "query.bibliographic",
        parts
          .map((part) =>
            part.kind === "phrase" ? `"${part.value}"` : (part as { value: string }).value,
          )
          .join(" "),
      );
      url.searchParams.set("rows", String(limitOf(search)));
      const dates = [
        ...(search.yearFrom !== undefined ? [`from-pub-date:${search.yearFrom}`] : []),
        ...(search.yearTo !== undefined ? [`until-pub-date:${search.yearTo}`] : []),
      ];
      if (dates.length > 0) url.searchParams.set("filter", dates.join(","));
      if (options.mailto !== undefined) url.searchParams.set("mailto", options.mailto);
      return { status: "ok", requests: [url.toString()] };
    },
    nextPage: (body, request) =>
      nextPageUrl(
        jsonCount(body, (value) => (value.message as Record<string, unknown> | undefined)?.items),
        request,
        { param: "offset", sizeParam: "rows", first: 0, kind: "offset" },
      ),
    count: (body) =>
      jsonCount(body, (value) => (value.message as Record<string, unknown> | undefined)?.items),
    total: (body) =>
      statedTotal(
        body,
        (value) => (value.message as Record<string, unknown> | undefined)?.["total-results"],
      ),
  };
}
