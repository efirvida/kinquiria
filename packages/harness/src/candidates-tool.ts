/**
 * Candidates for further reading, and accepting one — ADR-0010 decision 8.
 *
 * Candidates are the library's pending references that carry a DOI. Reaching one by following a
 * citation does not make it relevant: accepting it is a person's decision, made looking at what
 * the database says it is. Accepting fetches its metadata and admits it as a source through the
 * library's ordinary path; connecting the citing source to it is then one `enrichReferences` away.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  budgeted,
  fetchHttp,
  type HttpClient,
  lookupCrossrefWork,
} from "@gentle-science/discovery";
import {
  admitImport,
  ingestProviderJson,
  loadCatalogState,
  loadLibraryState,
} from "@gentle-science/library";
import { assertLedgerTree, workspacePath } from "./pdf.js";
import { type ConfirmUi, WRITE_ACTOR } from "./write-tools.js";

const DOI_IN_TEXT = /doi:\s*(10\.\d{4,9}\/\S+)/i;

function doiInText(text: string): string | undefined {
  let doi = DOI_IN_TEXT.exec(text)?.[1]?.toLowerCase();
  if (doi === undefined) return undefined;
  let unmatched = 0;
  for (const char of doi) {
    if (char === "(") unmatched++;
    else if (char === ")") unmatched--;
  }
  // Punctuation may alternate with closing parentheses around a citation.
  for (;;) {
    doi = doi.replace(/[.,;:]+$/, "");
    if (!doi.endsWith(")") || unmatched >= 0) return doi;
    doi = doi.slice(0, -1);
    unmatched++;
  }
}

function openLibrary(workspace: string, libraryRoot: string): string {
  const root = workspacePath(workspace, libraryRoot);
  assertLedgerTree(workspace, root);
  if (!existsSync(join(root, "library"))) throw new Error("an existing library is required");
  return root;
}

export interface Candidate {
  readonly doi: string;
  readonly rawText: string;
  readonly pendingIds: readonly string[];
  readonly citedBy: readonly string[];
  readonly citedByCount: number;
}

export async function listCandidates(request: {
  readonly workspace: string;
  readonly libraryRoot: string;
  readonly limit?: number;
}): Promise<{ candidates: readonly Candidate[]; withoutIdentifier: number; omitted: number }> {
  const root = openLibrary(request.workspace, request.libraryRoot);
  const { state } = loadCatalogState(root);
  const known = new Set(
    state.sources.flatMap((source) =>
      source.externalIds
        .filter((assertion) => assertion.scheme === "doi")
        .map((assertion) => assertion.value.toLowerCase()),
    ),
  );
  const sourceIds = new Set(state.sources.map((source) => source.id));
  const sourceByVersion = new Map(state.versions.map((version) => [version.id, version.sourceId]));
  const byDoi = new Map<string, { rawText: string; pendingIds: string[]; citedBy: Set<string> }>();
  let withoutIdentifier = 0;
  for (const pending of state.pending) {
    if (pending.rawText === undefined) continue;
    const doi = doiInText(pending.rawText);
    if (doi === undefined) {
      withoutIdentifier++;
      continue;
    }
    if (known.has(doi)) continue;
    const entry = byDoi.get(doi) ?? {
      rawText: pending.rawText.slice(0, 300),
      pendingIds: [],
      citedBy: new Set<string>(),
    };
    entry.pendingIds.push(pending.id);
    const sourceId =
      pending.citingVersionId === undefined
        ? undefined
        : sourceByVersion.get(pending.citingVersionId);
    if (sourceId !== undefined && sourceIds.has(sourceId)) entry.citedBy.add(sourceId);
    byDoi.set(doi, entry);
  }
  const all = [...byDoi.entries()]
    .map(([doi, entry]) => ({
      doi,
      rawText: entry.rawText,
      pendingIds: entry.pendingIds,
      citedBy: [...entry.citedBy].sort(),
      citedByCount: entry.citedBy.size,
    }))
    .sort((a, b) => b.citedByCount - a.citedByCount || (a.doi < b.doi ? -1 : 1));
  const limit = Math.min(request.limit ?? 100, 200);
  return {
    candidates: all.slice(0, limit),
    withoutIdentifier,
    omitted: Math.max(0, all.length - limit),
  };
}

export interface AcceptRequest {
  readonly workspace: string;
  readonly libraryRoot: string;
  readonly doi: string;
  /** Most HTTP requests, 1 to 3. */
  readonly requestBudget: number;
}
export interface AcceptContext {
  readonly ui: ConfirmUi;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly http?: HttpClient;
  readonly now?: () => Date;
}

export async function acceptCandidate(
  request: AcceptRequest,
  context: AcceptContext,
): Promise<{
  status: "accepted" | "declined" | "already_a_source" | "not_found" | "failed" | "rejected";
  doi: string;
  sourceId?: string;
  note: string;
  problems: readonly string[];
}> {
  if (
    !Number.isInteger(request.requestBudget) ||
    request.requestBudget < 1 ||
    request.requestBudget > 3
  ) {
    throw new Error("requestBudget must be an integer from 1 to 3");
  }
  if (!context.ui.hasUI)
    throw new Error(
      "accepting a candidate needs a person to confirm it; this session has no interactive user",
    );
  const root = openLibrary(request.workspace, request.libraryRoot);
  const doi = request.doi.trim().toLowerCase();
  const { state } = loadCatalogState(root);
  const existing = state.sources.find((source) =>
    source.externalIds.some((a) => a.scheme === "doi" && a.value.toLowerCase() === doi),
  );
  if (existing !== undefined) {
    return {
      status: "already_a_source",
      doi,
      sourceId: existing.id,
      note: "It is already a source; nothing was fetched or changed.",
      problems: [],
    };
  }
  const http = budgeted(
    context.http ?? fetchHttp({ userAgent: "gentle-science research harness" }),
    request.requestBudget,
  );
  const mailto = context.env.GENTLE_SCIENCE_MAILTO;
  const found = await lookupCrossrefWork(doi, http, mailto ? { mailto } : {});
  if (found.status !== "found") {
    return {
      status: found.status === "not_found" ? "not_found" : "failed",
      doi,
      note: `Crossref: ${found.detail}. Nothing was changed.`,
      problems: [],
    };
  }
  const work = found.work;
  const title = Array.isArray(work.title) ? String(work.title[0] ?? "") : "";
  const authors = Array.isArray(work.author)
    ? work.author
        .map((a: { given?: string; family?: string }) =>
          [a.family, a.given].filter(Boolean).join(", "),
        )
        .slice(0, 6)
        .join("; ")
    : "";
  const citedBy = state.pending.filter(
    (p) => p.rawText?.toLowerCase().includes(doi) === true,
  ).length;
  const message = [
    `Add this work to the library as a source?`,
    `  DOI: ${doi}`,
    `  Title: ${title || "(none)"}`,
    `  Authors: ${authors || "(none)"}`,
    `Reached through ${citedBy} reference(s) in the library. Being cited does not make it relevant; accepting is your decision.`,
  ].join("\n");
  if (!(await context.ui.confirm("Accept candidate?", message))) {
    return { status: "declined", doi, note: "Declined; nothing was changed.", problems: [] };
  }
  const ingested = ingestProviderJson(JSON.stringify({ message: { items: [work] } }), {
    provider: "crossref",
  });
  const outcome = await admitImport({
    root,
    importId: `I-${String(state.imports.length + 1).padStart(4, "0")}`,
    format: ingested.format,
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(root),
    actor: { id: WRITE_ACTOR },
    ts: (context.now ?? (() => new Date()))().toISOString(),
    provider: "crossref",
  });
  const sourceId = outcome.entries.find((entry) => entry.sourceId !== undefined)?.sourceId;
  return {
    status: outcome.accepted ? "accepted" : "rejected",
    doi,
    ...(sourceId === undefined ? {} : { sourceId }),
    note: "To connect the citing source to it, run library_enrich_references on the citing source again (it is idempotent).",
    problems: [...ingested.problems, ...outcome.problems],
  };
}
