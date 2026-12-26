/**
 * How other works cite one reference of a library, for the agent: the snapshot a person already read in the Library, or
 * a read of its own that is not kept. The label of a citation is the provider's and never means support.
 */
import {
  budgeted,
  type CitingWork,
  fetchHttp,
  type HttpClient,
  lookupCitingWorks,
  providerKey,
} from "@kinquiria/discovery";
import { LibraryCatalog } from "@kinquiria/library";
import { confinedLibraryRoot } from "./libraries-tool.js";
import { snapshotStore } from "./snapshot-store.js";

/** What Semantic Scholar said about the citations of one DOI, and what the last read did when it failed. */
export interface CitingSnapshot {
  readonly doi: string;
  readonly read?: {
    readonly asOf: string;
    readonly citations: number;
    readonly cut: boolean;
    readonly works: readonly CitingWork[];
  };
  readonly failed?: { readonly at: string; readonly reason: "busy" | "unknown_work" | "failed" };
}

/** Kept by DOI: another reference with the same DOI has the same citations, and a corrected DOI starts again. */
export const citingSnapshots = (workspace: string) =>
  snapshotStore<CitingSnapshot>(workspace, "citing");

export const MAX_CITING_REQUESTS = 10;
const ROWS = 25;
const MAX_ROWS = 50;

export interface HowCitedRequest {
  readonly workspace: string;
  readonly libraryRoot: string;
  readonly sourceId: string;
  /** Most HTTP requests, 0 to 10; 0 answers only from what a person already read. */
  readonly requestBudget: number;
  readonly offset?: number;
  readonly limit?: number;
}

export async function howCited(
  request: HowCitedRequest,
  context: {
    readonly env: Readonly<Record<string, string | undefined>>;
    readonly credentialsPath: string;
    readonly http?: HttpClient;
    readonly now?: () => Date;
    readonly signal?: AbortSignal;
  },
) {
  const { requestBudget, sourceId, offset = 0, limit = ROWS } = request;
  const whole = (value: number, from: number, to: number) =>
    Number.isInteger(value) && value >= from && value <= to;
  if (!whole(requestBudget, 0, MAX_CITING_REQUESTS))
    throw new Error(`requestBudget must be an integer from 0 to ${MAX_CITING_REQUESTS}`);
  if (!whole(limit, 1, MAX_ROWS)) throw new Error(`limit must be an integer from 1 to ${MAX_ROWS}`);
  if (!whole(offset, 0, Number.MAX_SAFE_INTEGER))
    throw new Error("offset must be a positive integer");
  const root = confinedLibraryRoot(request.workspace, request.libraryRoot, true);
  const source = LibraryCatalog.open(root).state.sources.find(({ id }) => id === sourceId);
  if (source === undefined) throw new Error(`source ${sourceId} does not exist`);
  const doi = source.externalIds.find(({ scheme }) => scheme === "doi")?.value;
  if (doi === undefined)
    throw new Error(`source ${sourceId} has no DOI: its citations cannot be looked up`);

  let read = citingSnapshots(request.workspace).read(doi)?.read;
  const stored = read !== undefined;
  if (read === undefined) {
    if (requestBudget === 0) return { status: "not_read" as const, sourceId, doi };
    const answer = await lookupCitingWorks(doi, {
      http: budgeted(
        context.http ?? fetchHttp({ userAgent: "kinquiria research harness" }),
        requestBudget,
      ),
      apiKey: providerKey("SEMANTIC_SCHOLAR_API_KEY", context),
      signal: context.signal,
    });
    if (answer.status !== "read")
      return { status: answer.status, sourceId, doi, detail: `Semantic Scholar: ${answer.detail}` };
    const { works, citations, cut } = answer;
    read = { asOf: (context.now?.() ?? new Date()).toISOString(), works, citations, cut };
  }
  const works = read.works.slice(offset, offset + limit);
  return {
    status: "read" as const,
    sourceId,
    doi,
    provider: "Semantic Scholar",
    asOf: read.asOf,
    /** Kept in the project since a person read it, or read now and not kept. */
    from: stored ? ("snapshot" as const) : ("provider" as const),
    citations: read.citations,
    withSentence: read.works.length,
    cut: read.cut,
    works,
    omitted: read.works.length - works.length,
    note: "A label is what the provider says the citation is for. It never means support or contradiction: a person reads the sentence and decides. None of this is evidence for a claim.",
  };
}
