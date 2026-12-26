/**
 * How other works cite one work: the sentences they cite it in, from Semantic Scholar. It gives them for part of the
 * citations, and for fewer still it says what the citation is for. That label never says that a work agrees or
 * disagrees, and nothing here may be read that way.
 */
import { redact } from "./credentials.js";
import { BudgetExceededError, type HttpClient } from "./http.js";
import { semanticScholar } from "./providers-more.js";
import { type Clock, getWithRetry, realClock } from "./retry.js";

/** What a citation is for, as the provider labels it, in the order a reader wants them. */
export const CITATION_USES = ["result", "methodology", "background"] as const;
export type CitationUse = (typeof CITATION_USES)[number];

export interface CitingWork {
  readonly title: string;
  readonly year?: number;
  readonly doi?: string;
  readonly sentences: readonly string[];
  /** Empty when the provider does not say. */
  readonly uses: readonly CitationUse[];
}

export type CitingLookup =
  | {
      readonly status: "read";
      /** The works with a sentence: those that compare results first, those with no label last. */
      readonly works: readonly CitingWork[];
      /** All the citations that were read, with a sentence or without. */
      readonly citations: number;
      /** There are more citations than were read. */
      readonly cut: boolean;
    }
  | { readonly status: "unknown_work" | "busy" | "failed"; readonly detail: string };

const PAGE = 1000;
/** The service answers no further than 10 000 citations. */
const MAX_PAGES = 5;
/** What a page can bring is not ours: every text is one line, and no longer than this. */
const MAX_TITLE = 300;
const MAX_SENTENCE = 600;
const MAX_SENTENCES = 20;

const line = (value: unknown, max: number): string => {
  if (typeof value !== "string") return "";
  const text = value.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

/** One citation, when it has a sentence and a name to show it under. */
function citingWork(item: unknown): CitingWork | undefined {
  const { contexts, intents, citingPaper } = record(item);
  const paper = record(citingPaper);
  const sentences = [...new Set(list(contexts).map((text) => line(text, MAX_SENTENCE)))]
    .filter((text) => text !== "")
    .slice(0, MAX_SENTENCES);
  const doi = line(record(paper.externalIds).DOI, MAX_TITLE).toLowerCase();
  const title = line(paper.title, MAX_TITLE) || doi;
  if (sentences.length === 0 || title === "") return undefined;
  const said = list(intents);
  return {
    title,
    ...(Number.isInteger(paper.year) ? { year: paper.year as number } : {}),
    ...(doi === "" ? {} : { doi }),
    sentences,
    uses: CITATION_USES.filter((use) => said.includes(use)),
  };
}

const rank = ({ uses }: CitingWork): number =>
  uses[0] === undefined ? CITATION_USES.length : CITATION_USES.indexOf(uses[0]);

/** Reads up to `maxPages` pages of 1000 citations. A page that fails fails the whole read: half an answer is not kept. */
export async function lookupCitingWorks(
  doi: string,
  options: {
    readonly http: HttpClient;
    readonly apiKey?: string | undefined;
    readonly maxPages?: number;
    readonly clock?: Clock;
    readonly signal?: AbortSignal | undefined;
  },
): Promise<CitingLookup> {
  const { http, apiKey, signal, clock = realClock } = options;
  const provider = semanticScholar();
  const credentials = apiKey === undefined ? {} : { SEMANTIC_SCHOLAR_API_KEY: apiKey };
  const works: CitingWork[] = [];
  let citations = 0;
  let cut = false;
  for (let page = 0, offset: number | undefined = 0; offset !== undefined; page++) {
    if (page === Math.min(options.maxPages ?? MAX_PAGES, MAX_PAGES)) {
      cut = true;
      break;
    }
    const url = new URL(
      `https://api.semanticscholar.org/graph/v1/paper/DOI:${encodeURIComponent(doi)}/citations`,
    );
    url.searchParams.set("fields", "title,year,externalIds,contexts,intents");
    url.searchParams.set("limit", String(PAGE));
    url.searchParams.set("offset", String(offset));
    try {
      const response = await getWithRetry({
        http,
        ...(provider.authorize?.(url.toString(), credentials) ?? { url: url.toString() }),
        minIntervalMs: provider.minIntervalMs,
        clock,
        signal,
      });
      const { status } = response;
      if (status === 404) return { status: "unknown_work", detail: "it does not know this DOI" };
      if (status === 429) return { status: "busy", detail: "HTTP 429" };
      if (status < 200 || status >= 300) return { status: "failed", detail: `HTTP ${status}` };
      const answer = record(JSON.parse(response.body));
      if (!Array.isArray(answer.data))
        return { status: "failed", detail: "the answer has no citations" };
      citations += answer.data.length;
      for (const item of answer.data) {
        const work = citingWork(item);
        if (work !== undefined) works.push(work);
      }
      // `next` is where the following page starts; there is none after the last one.
      const next = answer.next;
      offset = typeof next === "number" && next > offset ? next : undefined;
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof BudgetExceededError && page > 0) {
        cut = true;
        break;
      }
      const detail =
        error instanceof SyntaxError ? "the answer is not JSON" : (error as Error).message;
      return { status: "failed", detail: redact(detail, apiKey === undefined ? [] : [apiKey]) };
    }
  }
  return { status: "read", works: works.sort((a, b) => rank(a) - rank(b)), citations, cut };
}
