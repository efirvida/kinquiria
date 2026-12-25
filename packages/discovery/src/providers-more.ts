/**
 * Further provider connectors — ADR-0008. Each translates the typed query to the provider's
 * syntax or refuses; none is exercised against a live service by the tests, and the request
 * shapes follow the providers' documentation as I know it. A key, where one is used, is added
 * only when sending, in a header or in a parameter that is never recorded.
 */

import type { Connector, SearchOptions, Translation } from "./connector.js";
import { type Dialect, render, UnsupportedQuery } from "./dialect.js";
import { nextPageUrl } from "./paging.js";
import { statedTotal } from "./providers.js";
import type { QueryNode } from "./query.js";
import { walk } from "./query.js";

const clamp = (options: SearchOptions, max: number, fallback = 25) =>
  Math.max(1, Math.min(options.limit ?? fallback, max));
const hasField = (query: QueryNode) =>
  [...walk(query)].some((node) => "field" in node && node.field !== undefined);

function build(
  query: QueryNode,
  dialect: Dialect,
  make: (rendered: string) => string,
): Translation {
  try {
    return { status: "ok", requests: [make(render(query, dialect))] };
  } catch (error) {
    if (error instanceof UnsupportedQuery)
      return { status: "unsupported_query", reason: error.message };
    throw error;
  }
}

function countJson(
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

const quote = (value: string) => `"${value}"`;

// ---------------------------------------------------------------- arXiv

const ARXIV_FIELD = { title: "ti", abstract: "abs", author: "au" } as const;
const arxivDialect: Dialect = {
  leaf: (node) =>
    `${node.field ? ARXIV_FIELD[node.field] : "all"}:${node.kind === "phrase" ? quote(node.value) : node.value}`,
  and: "AND",
  or: "OR",
  not: { kind: "binary", op: "ANDNOT" },
};

/** arXiv: Atom feed, no key. Dates filter on submission. The service asks clients to space requests out. */
export function arxiv(): Connector {
  return {
    id: "arxiv",
    version: "arxiv-connector@1",
    verifiedLive: "2026-10-24",
    minIntervalMs: 3000,
    translate(query, options) {
      return build(query, arxivDialect, (rendered) => {
        const from = options.yearFrom === undefined ? undefined : `${options.yearFrom}01010000`;
        const to = options.yearTo === undefined ? undefined : `${options.yearTo}12312359`;
        const range =
          from === undefined && to === undefined
            ? ""
            : ` AND submittedDate:[${from ?? "199101010000"} TO ${to ?? "999912312359"}]`;
        const url = new URL("https://export.arxiv.org/api/query");
        url.searchParams.set("search_query", `${rendered}${range}`);
        url.searchParams.set("start", "0");
        url.searchParams.set("max_results", String(clamp(options, 200)));
        return url.toString();
      });
    },
    nextPage: (body, request) =>
      nextPageUrl(
        body.includes("<feed") ? (body.match(/<entry>/g) ?? []).length : undefined,
        request,
        { param: "start", sizeParam: "max_results", first: 0, kind: "offset" },
      ),
    count: (body) => (body.includes("<feed") ? (body.match(/<entry>/g) ?? []).length : undefined),
    total(body) {
      const stated = /<opensearch:totalResults[^>]*>\s*(\d+)\s*</.exec(body)?.[1];
      return stated === undefined ? undefined : Number(stated);
    },
  };
}

// ----------------------------------------------------- Semantic Scholar

const s2Dialect: Dialect = {
  leaf: (node) => (node.kind === "phrase" ? quote(node.value) : node.value),
  and: "+",
  or: "|",
  not: { kind: "prefix", op: "-" },
};

/** Semantic Scholar bulk search: boolean text query; an API key raises the rate limit. */
export function semanticScholar(): Connector {
  return {
    id: "semanticscholar",
    version: "semanticscholar-connector@1",
    verifiedLive: "2026-10-24",
    minIntervalMs: 1100,
    optionalAuth: ["SEMANTIC_SCHOLAR_API_KEY"],
    translate(query, options) {
      if (hasField(query))
        return {
          status: "unsupported_query",
          reason: "semanticscholar connector does not translate fielded terms",
        };
      return build(query, s2Dialect, (rendered) => {
        const url = new URL("https://api.semanticscholar.org/graph/v1/paper/search/bulk");
        url.searchParams.set("query", rendered);
        // This search has no order of relevance: unasked, it is that of its ids, and what is kept is as good as drawn.
        url.searchParams.set("sort", "citationCount:desc");
        url.searchParams.set(
          "fields",
          "title,year,venue,abstract,authors,externalIds,url,isOpenAccess,citationCount,fieldsOfStudy,publicationTypes,journal",
        );
        if (options.yearFrom !== undefined || options.yearTo !== undefined) {
          url.searchParams.set("year", `${options.yearFrom ?? ""}-${options.yearTo ?? ""}`);
        }
        return url.toString();
      });
    },
    nextPage(body, request) {
      let token: unknown;
      try {
        token = (JSON.parse(body) as Record<string, unknown>).next;
      } catch {
        return undefined;
      }
      if (typeof token !== "string" || token === "") return undefined;
      const url = new URL(request);
      url.searchParams.set("token", token);
      return url.toString();
    },
    count: (body) => countJson(body, (value) => value.data),
    total: (body) => statedTotal(body, (value) => value.total),
    truncate(body, max) {
      const page = JSON.parse(body) as { data: unknown[] };
      return JSON.stringify({ ...page, data: page.data.slice(0, max) });
    },
    authorize: (url, credentials) => ({
      url,
      ...(credentials.SEMANTIC_SCHOLAR_API_KEY
        ? { headers: { "x-api-key": credentials.SEMANTIC_SCHOLAR_API_KEY } }
        : {}),
    }),
  };
}

// --------------------------------------------------------------- PubMed

const PUBMED_TAG = { title: "[Title]", abstract: "[Abstract]", author: "[Author]" } as const;
const pubmedDialect: Dialect = {
  leaf: (node) =>
    `${node.kind === "phrase" ? quote(node.value) : node.value}${node.field ? PUBMED_TAG[node.field] : ""}`,
  and: "AND",
  or: "OR",
  not: { kind: "binary", op: "NOT" },
};
const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";

/** PubMed through NCBI E-utilities: a search for ids, then the full records of them (efetch). A key raises the rate limit. */
export function pubmed(): Connector {
  return {
    id: "pubmed",
    version: "pubmed-connector@1",
    verifiedLive: "2026-10-24",
    minIntervalMs: 340,
    optionalAuth: ["NCBI_API_KEY"],
    translate(query, options) {
      return build(query, pubmedDialect, (rendered) => {
        const url = new URL(`${EUTILS}/esearch.fcgi`);
        url.searchParams.set("db", "pubmed");
        url.searchParams.set("term", rendered);
        url.searchParams.set("retmode", "json");
        url.searchParams.set("retmax", String(clamp(options, 200)));
        if (options.yearFrom !== undefined || options.yearTo !== undefined) {
          url.searchParams.set("datetype", "pdat");
          url.searchParams.set("mindate", String(options.yearFrom ?? 1800));
          url.searchParams.set("maxdate", String(options.yearTo ?? 3000));
        }
        return url.toString();
      });
    },
    count: (body) =>
      /<PubmedArticleSet[\s/>]/.test(body)
        ? (body.match(/<PubmedArticle[\s/>]/g) ?? []).length
        : undefined,
    keep: (request) => !request.includes("/esearch.fcgi"),
    total: (body, request) =>
      request.includes("/esearch.fcgi")
        ? statedTotal(
            body,
            (value) => (value.esearchresult as Record<string, unknown> | undefined)?.count,
          )
        : undefined,
    nextPage(body, request, context) {
      if (!request.includes("/esearch.fcgi")) return undefined;
      let result: Record<string, unknown> | undefined;
      try {
        result = (JSON.parse(body) as Record<string, unknown>).esearchresult as
          | Record<string, unknown>
          | undefined;
      } catch {
        return undefined;
      }
      const ids = result?.idlist;
      const stated = Number(result?.count);
      const url = new URL(request);
      const size = Number(url.searchParams.get("retmax"));
      const taken =
        Number(url.searchParams.get("retstart") ?? 0) + (Array.isArray(ids) ? ids.length : 0);
      // A short page means the ids ran out; the count says whether more match than were taken.
      if (!Array.isArray(ids) || ids.length < size || !(stated > taken)) return undefined;
      const remaining = (context?.wanted ?? size) - taken;
      if (remaining < 1) return undefined;
      url.searchParams.set("retstart", String(taken));
      url.searchParams.set("retmax", String(Math.min(remaining, 200)));
      return url.toString();
    },
    followUp(body, request) {
      if (!request.includes("/esearch.fcgi")) return undefined;
      let ids: unknown;
      try {
        ids = (
          (JSON.parse(body) as Record<string, unknown>).esearchresult as
            | Record<string, unknown>
            | undefined
        )?.idlist;
      } catch {
        return undefined;
      }
      if (!Array.isArray(ids) || ids.length === 0) return undefined;
      // efetch, not esummary: only efetch carries the abstract and the keywords.
      const url = new URL(`${EUTILS}/efetch.fcgi`);
      url.searchParams.set("db", "pubmed");
      url.searchParams.set("id", ids.map(String).join(","));
      url.searchParams.set("retmode", "xml");
      url.searchParams.set("rettype", "abstract");
      return [url.toString()];
    },
    authorize(url, credentials) {
      if (!credentials.NCBI_API_KEY) return { url };
      const signed = new URL(url);
      signed.searchParams.set("api_key", credentials.NCBI_API_KEY);
      return { url: signed.toString() };
    },
  };
}

// ----------------------------------------------------------------- IEEE

const IEEE_FIELD = {
  title: '"Document Title"',
  abstract: '"Abstract"',
  author: '"Authors"',
} as const;
const ieeeDialect: Dialect = {
  leaf: (node) => {
    const value = node.kind === "phrase" ? quote(node.value) : node.value;
    return node.field ? `${IEEE_FIELD[node.field]}:${value}` : value;
  },
  and: "AND",
  or: "OR",
  not: { kind: "binary", op: "NOT" },
};

/** IEEE Xplore metadata search. Needs `IEEE_XPLORE_API_KEY`, sent as the `apikey` parameter only on the wire. */
export function ieee(): Connector {
  return {
    id: "ieee",
    version: "ieee-connector@1",
    minIntervalMs: 500,
    auth: ["IEEE_XPLORE_API_KEY"],
    translate(query, options) {
      return build(query, ieeeDialect, (rendered) => {
        const url = new URL("https://ieeexploreapi.ieee.org/api/v1/search/articles");
        url.searchParams.set("querytext", rendered);
        url.searchParams.set("max_records", String(clamp(options, 200)));
        if (options.yearFrom !== undefined)
          url.searchParams.set("start_year", String(options.yearFrom));
        if (options.yearTo !== undefined) url.searchParams.set("end_year", String(options.yearTo));
        return url.toString();
      });
    },
    nextPage: (body, request) =>
      nextPageUrl(
        countJson(body, (value) => value.articles),
        request,
        { param: "start_record", sizeParam: "max_records", first: 1, kind: "offset" },
      ),
    count: (body) => countJson(body, (value) => value.articles),
    total: (body) => statedTotal(body, (value) => value.total_records),
    authorize(url, credentials) {
      const signed = new URL(url);
      const key = credentials.IEEE_XPLORE_API_KEY ?? "";
      signed.searchParams.set("apikey", key);
      // The reference client sends the key both ways; some gateways read only the header.
      return { url: signed.toString(), headers: { "X-API-Key": key } };
    },
  };
}

// --------------------------------------------------------------- Scopus

const scopusDialect: Dialect = {
  leaf: (node) => {
    const value = node.kind === "phrase" ? quote(node.value) : node.value;
    const tag =
      node.field === "title"
        ? "TITLE"
        : node.field === "abstract"
          ? "ABS"
          : node.field === "author"
            ? "AUTHOR-NAME"
            : "TITLE-ABS-KEY";
    return `${tag}(${value})`;
  },
  and: "AND",
  or: "OR",
  not: { kind: "binary", op: "AND NOT" },
};

function countScopus(body: string): number | undefined {
  return countJson(body, (value) => {
    const entries = (value["search-results"] as Record<string, unknown> | undefined)?.entry;
    return Array.isArray(entries) ? entries.filter((entry) => !("error" in entry)) : undefined;
  });
}

/** Scopus Search API. Needs `SCOPUS_API_KEY`, sent as a header. The standard view returns at most 25 per request. */
export function scopus(): Connector {
  return {
    id: "scopus",
    version: "scopus-connector@1",
    verifiedLive: "2026-10-24",
    minIntervalMs: 500,
    auth: ["SCOPUS_API_KEY"],
    translate(query, options) {
      return build(query, scopusDialect, (rendered) => {
        const url = new URL("https://api.elsevier.com/content/search/scopus");
        url.searchParams.set("query", rendered);
        url.searchParams.set("count", String(clamp(options, 25)));
        url.searchParams.set("view", "STANDARD");
        if (options.yearFrom !== undefined || options.yearTo !== undefined) {
          url.searchParams.set("date", `${options.yearFrom ?? 1900}-${options.yearTo ?? 2100}`);
        }
        return url.toString();
      });
    },
    nextPage: (body, request) =>
      nextPageUrl(countScopus(body), request, {
        param: "start",
        sizeParam: "count",
        first: 0,
        kind: "offset",
      }),
    count: countScopus,
    total: (body) =>
      statedTotal(
        body,
        (value) =>
          (value["search-results"] as Record<string, unknown> | undefined)?.[
            "opensearch:totalResults"
          ],
      ),
    authorize: (url, credentials) => ({
      url,
      headers: { "X-ELS-APIKey": credentials.SCOPUS_API_KEY ?? "", Accept: "application/json" },
    }),
  };
}

// ------------------------------------------------------- Web of Science

const wosDialect: Dialect = {
  leaf: (node) => {
    const value = node.kind === "phrase" ? quote(node.value) : node.value;
    const tag = node.field === "title" ? "TI" : node.field === "author" ? "AU" : "TS";
    return `${tag}=(${value})`;
  },
  and: "AND",
  or: "OR",
  not: { kind: "binary", op: "NOT" },
};

/** Web of Science Starter API. Needs `WOS_API_KEY`, sent as a header. Abstract-only terms are not expressible. */
export function wos(): Connector {
  return {
    id: "wos",
    version: "wos-connector@1",
    minIntervalMs: 1000,
    auth: ["WOS_API_KEY"],
    translate(query, options) {
      if ([...walk(query)].some((node) => "field" in node && node.field === "abstract")) {
        return { status: "unsupported_query", reason: "wos connector has no abstract-only field" };
      }
      return build(query, wosDialect, (rendered) => {
        const years =
          options.yearFrom !== undefined || options.yearTo !== undefined
            ? ` AND PY=${options.yearFrom ?? 1900}-${options.yearTo ?? 2100}`
            : "";
        const url = new URL("https://api.clarivate.com/apis/wos-starter/v1/documents");
        url.searchParams.set("q", years === "" ? rendered : `(${rendered}${years})`);
        url.searchParams.set("limit", String(clamp(options, 50)));
        url.searchParams.set("db", "WOS");
        return url.toString();
      });
    },
    nextPage: (body, request) =>
      nextPageUrl(
        countJson(body, (value) => value.hits),
        request,
        { param: "page", sizeParam: "limit", first: 1, kind: "page" },
      ),
    count: (body) => countJson(body, (value) => value.hits),
    total: (body) =>
      statedTotal(body, (value) => (value.metadata as Record<string, unknown> | undefined)?.total),
    authorize: (url, credentials) => ({
      url,
      headers: { "X-ApiKey": credentials.WOS_API_KEY ?? "" },
    }),
  };
}
