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
 * OpenAlex: its search takes quoted phrases, AND, OR, NOT and parentheses. Terms without a field are looked for in the
 * title and the abstract: in the full text the same searches bury what matters (measured, ADR-0021). Fielded terms become
 * `title.search`, `abstract.search`, `raw_author_name.search` filters when the whole query can be
 * said that way; otherwise the query is refused, naming the construct.
 */
export function openalex(
  options: { readonly mailto?: string; readonly within?: "everything" | "title_and_abstract" } = {},
): Connector {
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
      if (free !== undefined) {
        // A filter cannot carry a comma or a bar: such a text is searched for everywhere.
        if (options.within !== "everything" && !/[,|]/.test(free))
          filters.push(`title_and_abstract.search:${free}`);
        else url.searchParams.set("search", free);
      }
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

/** The most simple searches one query may become: what a run asks of one provider (`MAX_REQUESTS_PER_CONNECTOR`). */
const MAX_ALTERNATIVES = 6;

/**
 * The alternatives of a query, each an AND of plain terms and phrases: `(a OR b) AND c` is `a AND c`, `b AND c`.
 * Undefined when a part cannot be said that way (NOT, a field) or when there are more than `MAX_ALTERNATIVES`.
 */
function alternatives(node: QueryNode): QueryNode[][] | undefined {
  if (node.kind === "not") return undefined;
  if (node.kind === "term" || node.kind === "phrase")
    return node.field === undefined ? [[node]] : undefined;
  let all: QueryNode[][] = node.kind === "or" ? [] : [[]];
  for (const item of node.items) {
    const inner = alternatives(item);
    if (inner === undefined) return undefined;
    all =
      node.kind === "or"
        ? [...all, ...inner]
        : all.flatMap((left) => inner.map((right) => [...left, ...right]));
    if (all.length > MAX_ALTERNATIVES) return undefined;
  }
  return all;
}

/**
 * Crossref: a free-text bibliographic query, so one request says only an AND of plain terms and phrases. A query with
 * OR is asked as several of them (ADR-0074), each for its share of the records; NOT and fields are refused.
 */
export function crossref(options: { readonly mailto?: string } = {}): Connector {
  return {
    id: "crossref",
    version: "crossref-connector@1",
    verifiedLive: "2026-10-24",
    minIntervalMs: 100,
    translate(query, search) {
      const searches = alternatives(query);
      if (searches === undefined) {
        return {
          status: "unsupported_query",
          reason: `crossref connector expresses only AND of plain terms and phrases, or an OR of at most ${MAX_ALTERNATIVES} of them`,
        };
      }
      const dates = [
        ...(search.yearFrom !== undefined ? [`from-pub-date:${search.yearFrom}`] : []),
        ...(search.yearTo !== undefined ? [`until-pub-date:${search.yearTo}`] : []),
      ];
      const share = Math.ceil(limitOf(search) / searches.length);
      const requests = searches.map((parts) => {
        const url = new URL("https://api.crossref.org/works");
        const words = parts.map((part) =>
          part.kind === "phrase" ? `"${part.value}"` : (part as { value: string }).value,
        );
        url.searchParams.set("query.bibliographic", words.join(" "));
        url.searchParams.set("rows", String(share));
        if (dates.length > 0) url.searchParams.set("filter", dates.join(","));
        if (options.mailto !== undefined) url.searchParams.set("mailto", options.mailto);
        return url.toString();
      });
      return { status: "ok", requests };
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
