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

/** OpenAlex: its `search` takes quoted phrases, AND, OR, NOT and parentheses. Fielded terms are not translated. */
export function openalex(options: { readonly mailto?: string } = {}): Connector {
  return {
    id: "openalex",
    version: "openalex-connector@1",
    minIntervalMs: 150,
    optionalAuth: ["OPENALEX_API_KEY"],
    translate(query, search) {
      if ([...walk(query)].some((node) => "field" in node && node.field !== undefined)) {
        return {
          status: "unsupported_query",
          reason: "openalex connector does not translate fielded terms",
        };
      }
      const url = new URL("https://api.openalex.org/works");
      url.searchParams.set("search", formatQuery(query));
      if (search.yearFrom !== undefined || search.yearTo !== undefined) {
        url.searchParams.set(
          "filter",
          `publication_year:${search.yearFrom ?? ""}-${search.yearTo ?? ""}`,
        );
      }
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
  };
}
