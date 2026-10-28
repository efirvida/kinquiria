/**
 * Grounded retrieval over a library's stored full texts — ADR-0007.
 *
 * The index is derived: it is rebuilt on each call from the text assets the library holds, by
 * extracting again from the original bytes with the extractor the text asset names, so nothing
 * but the library is the record. Hits carry the source, the stored text asset and a character
 * range into it; no match is `no_evidence`; sources without text are listed as degraded. A hit
 * says where text exists, not that it supports anything.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  ASSET_MEDIA_TYPE,
  type AssetRecord,
  buildRetrievalIndex,
  extractTextWithAsync,
  type IndexInput,
  loadCatalogState,
  type RetrievalResult,
  readAsset,
  retrieve,
} from "@gentle-science/library";
import { registerPdfExtractor } from "./acquire-tools.js";
import { assertLedgerTree, workspacePath } from "./pdf.js";

export interface RetrieveRequest {
  readonly workspace: string;
  readonly libraryRoot: string;
  readonly query: string;
  readonly sourceIds?: readonly string[];
  readonly limit?: number;
  readonly match?: "any" | "all";
}

export async function retrieveFromLibrary(request: RetrieveRequest): Promise<RetrievalResult> {
  if (request.query.trim() === "") throw new Error("query is required");
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLedgerTree(request.workspace, root);
  if (!existsSync(join(root, "library"))) throw new Error("an existing library is required");
  const { state } = loadCatalogState(root);

  const wanted = request.sourceIds === undefined ? undefined : new Set(request.sourceIds);
  const versionsBySource = new Map<string, string[]>();
  for (const version of state.versions) {
    versionsBySource.set(version.sourceId, [
      ...(versionsBySource.get(version.sourceId) ?? []),
      version.id,
    ]);
  }
  const assetsOf = (versionId: string): AssetRecord[] =>
    state.assets.filter((asset) => asset.sourceVersionId === versionId);

  const restore = registerPdfExtractor();
  try {
    const inputs: IndexInput[] = [];
    for (const source of state.sources) {
      if (wanted !== undefined && !wanted.has(source.id)) continue;
      // The newest version that has a text asset whose original is still stored.
      const versions = (versionsBySource.get(source.id) ?? []).sort().reverse();
      let input: IndexInput = { sourceId: source.id };
      for (const versionId of versions) {
        // A version may also hold an intermediate (GROBID's TEI is derived from a PDF kept in an
        // older version): the text asset is the derived text/plain, its original is found anywhere.
        const text = assetsOf(versionId).find(
          (asset) => asset.mediaType === ASSET_MEDIA_TYPE.text && asset.derivedFrom !== undefined,
        );
        const original = state.assets.find((asset) => asset.byteHash === text?.derivedFrom);
        if (text === undefined || original === undefined) continue;
        const extracted = await extractTextWithAsync(
          text.extractor,
          original.mediaType,
          readAsset(root, original.byteHash),
        );
        // The stored text asset is what hits point into; it is reproduced by the extractor it names, and one that no longer reproduces it is not used.
        if (extracted.status !== "extracted" || extracted.textHash !== text.byteHash) continue;
        input = { sourceId: source.id, extracted };
        break;
      }
      inputs.push(input);
    }
    const index = await buildRetrievalIndex(inputs);
    return retrieve(index, request.query, {
      ...(request.sourceIds === undefined ? {} : { sourceIds: request.sourceIds }),
      ...(request.limit === undefined ? {} : { limit: request.limit }),
      ...(request.match === undefined ? {} : { match: request.match }),
    });
  } finally {
    restore();
  }
}
