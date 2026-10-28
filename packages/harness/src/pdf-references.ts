import { existsSync } from "node:fs";
import { join } from "node:path";
import type { grobidReferences } from "@gentle-science/discovery";
import {
  admitReferences,
  ingestExtractedReferences,
  loadCatalogState,
  loadLibraryState,
  type PdfStructureProvider,
  readAsset,
} from "@gentle-science/library";
import { GrobidProvider } from "./grobid-provider.js";
import { assertLedgerTree, workspacePath } from "./pdf.js";
import { WRITE_ACTOR } from "./write-tools.js";

export interface PdfReferencesRequest {
  readonly workspace: string;
  readonly libraryRoot: string;
  readonly sourceId: string;
  readonly grobidUrl?: string;
}

export interface PdfReferencesContext {
  readonly post?: NonNullable<Parameters<typeof grobidReferences>[1]>["post"];
  readonly now?: () => Date;
  /** The engine that reads the references; a local GROBID (at `grobidUrl`, through `post`) when absent. */
  readonly provider?: PdfStructureProvider;
}

export interface PdfReferencesResult {
  readonly status: "extracted" | "no_pdf" | "engine_unavailable" | "failed" | "no_references";
  readonly sourceId: string;
  readonly references: number;
  /** Edges already present or added for the selected PDF version. */
  readonly edges: number;
  readonly pending: number;
  readonly note: string;
  readonly problems: readonly string[];
}

/** Extract locally and use the same reference admission path as Crossref enrichment. */
export async function extractPdfReferences(
  request: PdfReferencesRequest,
  context: PdfReferencesContext = {},
): Promise<PdfReferencesResult> {
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLedgerTree(request.workspace, root);
  if (!existsSync(join(root, "library"))) throw new Error("an existing library is required");
  const { state } = loadCatalogState(root);
  if (!state.sources.some((source) => source.id === request.sourceId))
    throw new Error(`source ${request.sourceId} does not exist`);
  const base = {
    sourceId: request.sourceId,
    references: 0,
    edges: 0,
    pending: 0,
    problems: [] as string[],
  };
  const version = state.versions
    .filter(
      (candidate) =>
        candidate.sourceId === request.sourceId &&
        state.assets.some(
          (asset) =>
            asset.sourceVersionId === candidate.id && asset.mediaType === "application/pdf",
        ),
    )
    .sort((a, b) => (a.id < b.id ? 1 : -1))[0];
  const asset = state.assets.find(
    (candidate) =>
      candidate.sourceVersionId === version?.id && candidate.mediaType === "application/pdf",
  );
  if (version === undefined || asset === undefined) {
    return {
      ...base,
      status: "no_pdf",
      note: "No stored PDF asset: any full text came from another format. Try Crossref enrichment with library_enrich_references. Nothing was changed.",
    };
  }
  let bytes: Buffer;
  try {
    bytes = readAsset(root, asset.byteHash);
  } catch {
    return {
      ...base,
      status: "failed",
      note: "The stored PDF could not be read or failed its hash check. Nothing was changed.",
    };
  }
  const provider =
    context.provider ??
    new GrobidProvider({
      ...(request.grobidUrl === undefined ? {} : { baseUrl: request.grobidUrl }),
      ...(context.post === undefined ? {} : { post: context.post }),
    });
  const found = provider.references
    ? await provider.references(bytes)
    : ({ status: "unsupported" } as const);
  if (found.status === "unsupported") {
    return {
      ...base,
      status: "failed",
      note: `${provider.id} cannot read the references of a PDF. Nothing was changed.`,
    };
  }
  if (found.status !== "ok") {
    return {
      ...base,
      status: found.status === "unavailable" ? "engine_unavailable" : "failed",
      note:
        found.status === "unavailable"
          ? "GROBID runs locally; start it with GROBID=1 docker/devcontainer.sh shell. Nothing was changed."
          : `GROBID: ${found.detail}. Nothing was changed.`,
    };
  }
  const references = found.references;
  if (references.length === 0) {
    return {
      ...base,
      status: "no_references",
      note: "No references were extracted from this PDF. That is a fact about the PDF extraction, not evidence that the work cites nothing. Nothing was changed.",
    };
  }
  const inputName = `grobid:${asset.byteHash.slice(0, 12)}`;
  const ingested = ingestExtractedReferences(JSON.stringify({ references }), { inputName });
  const before = new Set(state.edges.map((edge) => edge.id));
  const outcome = await admitReferences({
    root,
    importId: `I-${String(state.imports.length + 1).padStart(4, "0")}`,
    format: ingested.format,
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    inputName: ingested.inputName ?? inputName,
    entries: ingested.entries,
    state: loadLibraryState(root),
    actor: { id: WRITE_ACTOR },
    ts: (context.now ?? (() => new Date()))().toISOString(),
    citingVersionId: version.id,
  });
  const after = loadCatalogState(root).state;
  const newEdges = after.edges.filter((edge) => !before.has(edge.id)).length;
  return {
    ...base,
    status: outcome.accepted ? "extracted" : "failed",
    references: references.length,
    edges: after.edges.filter((edge) => edge.citingVersionId === version.id).length,
    pending: after.pending.length,
    note: `${references.length} references extracted from the PDF; ${newEdges} new edges. References that are not yet sources stay pending as candidates; that they were reached does not make them relevant.`,
    problems: [...ingested.problems, ...outcome.problems],
  };
}
