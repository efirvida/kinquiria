import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  groupKeywordLabels,
  loadCatalogState,
  proposeAuthorMerges,
  referenceTree,
} from "@gentle-science/library";
import { assertLedgerTree, workspacePath } from "./pdf.js";

export const LIBRARY_QUERIES = ["reference_tree", "keyword_groups", "author_proposals"] as const;
export type LibraryQuery = (typeof LIBRARY_QUERIES)[number];

export interface LibraryQueryRequest {
  readonly workspace: string;
  readonly libraryRoot: string;
  /** Source id for `reference_tree`. */
  readonly id?: string;
  readonly direction?: "references" | "citations";
  readonly maxDepth?: number;
}

/** Cap on list sizes returned to the model; the rest is counted, not sent. */
export const LIBRARY_RESULT_LIMIT = 200;

function capped<T>(items: readonly T[]): { items: readonly T[]; omitted: number } {
  return {
    items: items.slice(0, LIBRARY_RESULT_LIMIT),
    omitted: Math.max(0, items.length - LIBRARY_RESULT_LIMIT),
  };
}

/**
 * Read-only views over an existing library directory. The root is validated before anything is
 * read; the library is never written, repaired or merged. Proposals and groups are derived.
 */
export async function queryLibrary(
  query: LibraryQuery,
  request: LibraryQueryRequest,
): Promise<unknown> {
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLedgerTree(request.workspace, root);
  if (!existsSync(join(root, "library"))) throw new Error("an existing library is required");
  const { state, problems } = loadCatalogState(root);
  switch (query) {
    case "reference_tree": {
      if (request.id === undefined || request.id === "")
        throw new Error("id is required: a source id");
      const tree = referenceTree({ edges: state.edges, versions: state.versions }, request.id, {
        direction: request.direction ?? "references",
        ...(request.maxDepth === undefined ? {} : { maxDepth: Math.min(request.maxDepth, 6) }),
      });
      return { ...tree, problems };
    }
    case "keyword_groups": {
      const { items, omitted } = capped(groupKeywordLabels(state.keywordLabels));
      return { groups: items, omitted, problems };
    }
    case "author_proposals": {
      const { items, omitted } = capped(proposeAuthorMerges(state.authors, state.authorships));
      return { proposals: items, omitted, problems };
    }
  }
}
