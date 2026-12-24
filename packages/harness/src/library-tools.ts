import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  type BibliometricNetwork,
  bibliometrics,
  buildBibliographicCoupling,
  buildCitation,
  buildCoauthorship,
  buildCocitation,
  buildKeywordCooccurrence,
  buildTermCooccurrence,
  type CountingMethod,
  exportVOSviewerJSON,
  exportVOSviewerText,
  extractKeywordCandidates,
  groupKeywordLabels,
  loadCatalogState,
  type NetworkKind,
  proposeAuthorMerges,
  referenceTree,
  withManualKeywords,
} from "@kinquiria/library";
import { listKeywordAssertions } from "./keyword-assertions.js";
import { assertLedgerTree, workspacePath } from "./pdf.js";

export const LIBRARY_QUERIES = [
  "reference_tree",
  "keyword_groups",
  "author_proposals",
  "keyword_candidates",
  "bibliometrics",
  "network",
  "network_export",
] as const;
export type LibraryQuery = (typeof LIBRARY_QUERIES)[number];

export interface LibraryQueryRequest {
  readonly workspace: string;
  readonly libraryRoot: string;
  /** Source id for `reference_tree`. */
  readonly id?: string;
  readonly direction?: "references" | "citations";
  readonly maxDepth?: number;
  readonly maxCandidates?: number;
  readonly top?: number;
  readonly kind?: NetworkKind;
  readonly counting?: CountingMethod;
  readonly entity?: "author" | "organisation" | "country" | "document" | "source";
  readonly expansion?: "none" | "normal-form" | "concepts";
  readonly collectionId?: string;
  readonly minOccurrences?: number;
  readonly minLinkStrength?: number;
  readonly format?: "json" | "text";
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
  const option =
    query === "keyword_candidates"
      ? "maxCandidates"
      : query === "bibliometrics"
        ? "top"
        : undefined;
  if (option !== undefined) {
    const value = request[option];
    const maximum = option === "maxCandidates" ? 100 : 50;
    if (value !== undefined && (!Number.isInteger(value) || value < 1 || value > maximum)) {
      throw new Error(`${option} must be an integer from 1 to ${maximum}`);
    }
  }
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLedgerTree(request.workspace, root);
  if (!existsSync(join(root, "library"))) throw new Error("an existing library is required");
  const loaded = loadCatalogState(root);
  const problems = loaded.problems;
  // The keywords of a reference are its declared labels plus the manual keywords that name it (ADR-0057).
  const state = withManualKeywords(
    loaded.state,
    listKeywordAssertions(root)
      .filter((assertion) => assertion.origin === "manual")
      .map((assertion) => ({
        label: assertion.label,
        sourceIds: assertion.refs.map((ref) => ref.slice(ref.indexOf(":") + 1)),
      })),
  );
  switch (query) {
    case "network":
    case "network_export": {
      const kind = request.kind ?? "coauthorship";
      const options = {
        ...(request.counting === undefined ? {} : { counting: request.counting }),
        ...(request.collectionId === undefined ? {} : { collectionId: request.collectionId }),
        ...(request.minOccurrences === undefined ? {} : { minOccurrences: request.minOccurrences }),
        ...(request.minLinkStrength === undefined
          ? {}
          : { minLinkStrength: request.minLinkStrength }),
      };
      const entity = request.entity;
      let network: BibliometricNetwork;
      switch (kind) {
        case "coauthorship":
          if (entity !== undefined && !["author", "organisation", "country"].includes(entity))
            throw new Error("invalid coauthorship entity");
          network = buildCoauthorship(state, {
            ...options,
            ...(entity === undefined
              ? {}
              : { entity: entity as "author" | "organisation" | "country" }),
          });
          break;
        case "keyword-cooccurrence":
          network = buildKeywordCooccurrence(state, {
            ...options,
            ...(request.expansion === undefined ? {} : { expansion: request.expansion }),
          });
          break;
        case "term-cooccurrence":
          network = buildTermCooccurrence(state, options);
          break;
        case "citation":
        case "cocitation":
        case "bibliographic-coupling": {
          if (entity !== undefined && !["document", "source", "author"].includes(entity))
            throw new Error("invalid citation entity");
          const builder =
            kind === "citation"
              ? buildCitation
              : kind === "cocitation"
                ? buildCocitation
                : buildBibliographicCoupling;
          network = builder(state, {
            ...options,
            ...(entity === undefined ? {} : { entity: entity as "document" | "source" | "author" }),
          });
          break;
        }
        default:
          throw new Error("invalid network kind");
      }
      if (query === "network") return { ...network, problems };
      const format = request.format ?? "json";
      if (format !== "json" && format !== "text") throw new Error("invalid export format");
      return {
        export: format === "json" ? exportVOSviewerJSON(network) : exportVOSviewerText(network),
        problems,
      };
    }
    case "keyword_candidates": {
      const labels = new Map(state.keywordLabels.map((label) => [label.id, label.label]));
      // The first stored abstract among the source's versions, when any was declared (#157).
      const abstractOf = (sourceId: string) =>
        state.versions.find((v) => v.sourceId === sourceId && v.abstract !== undefined)?.abstract;
      const documents = state.sources.map((source) => {
        const abstract = abstractOf(source.id);
        return {
          id: source.id,
          title: source.title,
          ...(abstract === undefined ? {} : { abstract }),
          keywords: source.keywordLabels.flatMap((id) => {
            const label = labels.get(id);
            return label === undefined ? [] : [label];
          }),
        };
      });
      return {
        candidates: extractKeywordCandidates(
          documents,
          request.maxCandidates === undefined ? {} : { maxCandidates: request.maxCandidates },
        ),
        problems,
      };
    }
    case "bibliometrics":
      return {
        ...bibliometrics(state, request.top === undefined ? {} : { top: request.top }),
        problems,
      };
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
      const { items, omitted } = capped(
        proposeAuthorMerges(state.authors, state.authorships, state.authorDecisions),
      );
      return { proposals: items, omitted, problems };
    }
  }
}
