/**
 * The structure of a stored PDF, through a local GROBID (#30, #153). GROBID's TEI is stored as
 * an asset derived from the PDF, and its text, with sections, figures, tables and formulas and
 * the PDF pages each lies on, becomes the version's extracted text. The PDF never leaves this
 * machine. Consolidation, which sends the parsed header and references to Crossref, is off
 * unless asked for.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import type { grobidFulltext } from "@gentle-science/discovery";
import {
  ASSET_MEDIA_TYPE,
  attachFullText,
  loadCatalogState,
  type PdfStructureProvider,
  readAsset,
  storeAsset,
} from "@gentle-science/library";
import { GrobidProvider } from "./grobid-provider.js";
import { assertLedgerTree, workspacePath } from "./pdf.js";
import { WRITE_ACTOR } from "./write-tools.js";

export interface StructureResult {
  readonly status: "extracted" | "no_pdf" | "engine_unavailable" | "failed";
  readonly sourceId: string;
  readonly versionId?: string;
  readonly consolidated?: boolean;
  /** Blocks by kind (heading, paragraph, figure, table, formula, …). */
  readonly blocks: Readonly<Record<string, number>>;
  /** PDF pages the extracted blocks lie on. */
  readonly pages: readonly number[];
  readonly problems: readonly string[];
}

export async function extractStructure(
  request: {
    readonly workspace: string;
    readonly libraryRoot: string;
    readonly sourceId: string;
    readonly grobidUrl?: string;
    readonly consolidate?: boolean;
  },
  context: {
    readonly post?: NonNullable<Parameters<typeof grobidFulltext>[1]>["post"];
    readonly now?: () => Date;
    /** The engine that reads the PDF; a local GROBID (at `grobidUrl`, through `post`) when absent. */
    readonly provider?: PdfStructureProvider;
  } = {},
): Promise<StructureResult> {
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLedgerTree(request.workspace, root);
  if (!existsSync(join(root, "library"))) throw new Error("an existing library is required");
  const { state } = loadCatalogState(root);
  if (!state.sources.some((s) => s.id === request.sourceId))
    throw new Error(`source ${request.sourceId} does not exist`);
  const base = { sourceId: request.sourceId, blocks: {}, pages: [], problems: [] as string[] };
  const pdf = state.assets
    .filter(
      (a) =>
        a.mediaType === ASSET_MEDIA_TYPE.pdf &&
        state.versions.some((v) => v.id === a.sourceVersionId && v.sourceId === request.sourceId),
    )
    .sort((a, b) => (a.sourceVersionId < b.sourceVersionId ? 1 : -1))[0];
  if (!pdf) return { ...base, status: "no_pdf" };
  const provider =
    context.provider ??
    new GrobidProvider({
      ...(request.grobidUrl ? { baseUrl: request.grobidUrl } : {}),
      ...(request.consolidate ? { consolidate: true } : {}),
      ...(context.post ? { post: context.post } : {}),
    });
  const answer = await provider.structure(readAsset(root, pdf.byteHash));
  if (answer.status === "unavailable")
    return { ...base, status: "engine_unavailable", problems: [answer.detail] };
  if (answer.status !== "ok") return { ...base, status: "failed", problems: [answer.detail] };
  const stored = storeAsset(root, answer.raw.bytes);
  const now = (context.now ?? (() => new Date()))().toISOString();
  const attached = await attachFullText({
    root,
    sourceId: request.sourceId,
    versionKind: "publication",
    acquired: {
      byteHash: stored.byteHash,
      mediaType: answer.raw.mediaType,
      bytes: stored.bytes,
      derivedFrom: pdf.byteHash,
      extractor: answer.raw.extractor,
      retrievedAt: now,
    },
    actor: { id: WRITE_ACTOR },
    ts: now,
  });
  if (!attached.accepted) return { ...base, status: "failed", problems: [...attached.problems] };
  const blocks: Record<string, number> = {};
  const pages = new Set<number>();
  if (attached.text.status === "extracted")
    for (const b of attached.text.blocks) {
      blocks[b.kind] = (blocks[b.kind] ?? 0) + 1;
      for (const p of b.pages ?? []) pages.add(p);
    }
  return {
    status: attached.text.status === "extracted" ? "extracted" : "failed",
    sourceId: request.sourceId,
    ...(attached.versionId ? { versionId: attached.versionId } : {}),
    consolidated: answer.raw.consolidated ?? false,
    blocks,
    pages: [...pages].sort((a, b) => a - b),
    problems: attached.text.status === "extracted" ? [] : [attached.text.reason],
  };
}
