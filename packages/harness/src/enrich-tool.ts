/**
 * Connect a library source to the works it cites — ADR-0010 decisions 2 and 8, ADR-0005.
 *
 * Asks Crossref for the references the publisher deposited with one DOI and admits them through
 * the library's reference route: a reference that is already a source becomes a citation edge; any
 * other stays pending with its raw text. Pending references are the candidates for further
 * reading, and they are not relevant just because they were reached: accepting one is a separate
 * decision. A reference never creates a source here. Repeating it changes nothing.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  budgeted,
  crossrefReferences,
  fetchHttp,
  type HttpClient,
  lookupCrossrefWork,
} from "@gentle-science/discovery";
import {
  admitReferences,
  ingestExtractedReferences,
  loadCatalogState,
  loadLibraryState,
} from "@gentle-science/library";
import { assertLedgerTree, workspacePath } from "./pdf.js";
import { WRITE_ACTOR } from "./write-tools.js";

export interface EnrichRequest {
  readonly workspace: string;
  readonly libraryRoot: string;
  readonly sourceId: string;
  /** Most HTTP requests, 1 to 5. One lookup is normally enough. */
  readonly requestBudget: number;
}

export interface EnrichContext {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly http?: HttpClient;
  readonly now?: () => Date;
}

export interface EnrichResult {
  readonly status: "enriched" | "no_references_deposited" | "not_found" | "failed" | "rejected";
  readonly sourceId: string;
  readonly references: number;
  /** Edges that exist after this run for this source's version (new or already there). */
  readonly edges: number;
  readonly pending: number;
  readonly note: string;
  readonly problems: readonly string[];
}

export async function enrichReferences(
  request: EnrichRequest,
  context: EnrichContext,
): Promise<EnrichResult> {
  if (
    !Number.isInteger(request.requestBudget) ||
    request.requestBudget < 1 ||
    request.requestBudget > 5
  ) {
    throw new Error("requestBudget must be an integer from 1 to 5");
  }
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLedgerTree(request.workspace, root);
  if (!existsSync(join(root, "library"))) throw new Error("an existing library is required");
  const { state } = loadCatalogState(root);
  const source = state.sources.find((candidate) => candidate.id === request.sourceId);
  if (source === undefined) throw new Error(`source ${request.sourceId} does not exist`);
  const doi = source.externalIds.find((assertion) => assertion.scheme === "doi")?.value;
  const version = state.versions
    .filter((candidate) => candidate.sourceId === source.id)
    .sort((a, b) => (a.id < b.id ? 1 : -1))[0];
  const base = {
    sourceId: request.sourceId,
    references: 0,
    edges: 0,
    pending: 0,
    problems: [] as string[],
  };
  if (doi === undefined) {
    throw new Error(`source ${request.sourceId} has no DOI: references are not looked up by title`);
  }
  if (version === undefined)
    throw new Error(`source ${request.sourceId} has no version to cite from`);

  const http = budgeted(
    context.http ?? fetchHttp({ userAgent: "gentle-science research harness" }),
    request.requestBudget,
  );
  const mailto = context.env.GENTLE_SCIENCE_MAILTO;
  const found = await lookupCrossrefWork(doi, http, mailto ? { mailto } : {});
  if (found.status !== "found") {
    return {
      ...base,
      status: found.status === "not_found" ? "not_found" : "failed",
      note: `Crossref: ${found.detail}. Nothing was changed.`,
    };
  }
  const references = crossrefReferences(found.work);
  if (references.length === 0) {
    return {
      ...base,
      status: "no_references_deposited",
      note: "Crossref has no references deposited for this work. That is a fact about the deposit, not evidence that the work cites nothing.",
    };
  }

  const ingested = ingestExtractedReferences(JSON.stringify({ references }), {
    inputName: `crossref:${doi}`,
  });
  const importId = `I-${String(state.imports.length + 1).padStart(4, "0")}`;
  const before = new Set(loadCatalogState(root).state.edges.map((edge) => edge.id));
  const outcome = await admitReferences({
    root,
    importId,
    format: ingested.format,
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    inputName: ingested.inputName ?? `crossref:${doi}`,
    entries: ingested.entries,
    state: loadLibraryState(root),
    actor: { id: WRITE_ACTOR },
    ts: (context.now ?? (() => new Date()))().toISOString(),
    citingVersionId: version.id,
  });
  const after = loadCatalogState(root).state;
  const edges = after.edges.filter((edge) => edge.citingVersionId === version.id).length;
  const newEdges = after.edges.filter((edge) => !before.has(edge.id)).length;
  return {
    ...base,
    status: outcome.accepted ? "enriched" : "rejected",
    references: references.length,
    edges,
    pending: after.pending.length,
    note: `${references.length} references deposited at Crossref; ${newEdges} new edges. References that are not yet sources stay pending as candidates; that they were reached does not make them relevant.`,
    problems: [...ingested.problems, ...outcome.problems],
  };
}
