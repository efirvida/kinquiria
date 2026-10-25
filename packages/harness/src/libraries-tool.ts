/** Workspace-confined management and view-only federation. No existing source ids are changed. */
import {
  createLibrary,
  type DegradedNote,
  inspectLibrary,
  LibraryCatalog,
  type LibraryLocation,
  listLibraries,
  normalizeIdentifier,
  qualifyRef,
  type RetrievalHit,
  readLibraryRegistry,
  registerLibrary,
  renameLibrary,
  resolveLibraryPath,
} from "@gentle-science/library";
import { assertLedgerTree, workspacePath } from "./pdf.js";
import { retrieveFromLibrary } from "./retrieve-tool.js";
import { WRITE_ACTOR, type WriteContext } from "./write-tools.js";

function confined(workspace: string, path: string): string {
  const root = workspacePath(workspace, path);
  assertLedgerTree(workspace, root);
  return root;
}
function registryPath(workspace: string, path: string): string {
  const registry = workspacePath(workspace, path);
  // Inspect metadata first; never traverse a registry-supplied root before checking containment.
  for (const entry of readLibraryRegistry(registry)) confined(workspace, entry.root);
  return registry;
}
export function listLibrariesTool(request: { workspace: string; registry: string }) {
  return listLibraries(registryPath(request.workspace, request.registry));
}
export function createLibraryTool(
  request: { workspace: string; libraryRoot: string; id: string; name: string },
  context: Pick<WriteContext, "now">,
) {
  const root = confined(request.workspace, request.libraryRoot);
  const manifest = createLibrary({
    root,
    id: request.id,
    name: request.name,
    ts: (context.now ?? (() => new Date()))().toISOString(),
  });
  return { status: "created" as const, manifest, actor: WRITE_ACTOR };
}
export function registerLibraryTool(request: {
  workspace: string;
  libraryRoot: string;
  registry: string;
}) {
  const root = confined(request.workspace, request.libraryRoot);
  const registry = registryPath(request.workspace, request.registry);
  registerLibrary({ root, registry });
  return { status: "registered" as const, actor: WRITE_ACTOR };
}
/** Renaming changes existing metadata, so unlike additive creation/registration it needs confirmation. */
export async function renameLibraryTool(
  request: { workspace: string; libraryRoot: string; name: string },
  context: WriteContext,
) {
  if (!context.ui.hasUI)
    throw new Error(
      "renaming a library needs a person to confirm it; this session has no interactive user",
    );
  const root = confined(request.workspace, request.libraryRoot);
  if (
    !(await context.ui.confirm(
      "Rename library?",
      `${root}\nNew display name: ${request.name}\nThe library id stays unchanged.`,
    ))
  )
    return { status: "declined" as const, actor: WRITE_ACTOR };
  // Recheck paths after the asynchronous human gate, before writing.
  confined(request.workspace, root);
  return {
    status: "renamed" as const,
    manifest: renameLibrary({ root, name: request.name }),
    actor: WRITE_ACTOR,
  };
}
interface AcrossRequest {
  readonly workspace: string;
  readonly libraries: readonly LibraryLocation[];
}
function checkedLibraries(request: AcrossRequest): readonly LibraryLocation[] {
  // Validate all boundaries before any catalog reads, even for entries reported as missing.
  const roots = request.libraries.map((x) =>
    x.root === undefined ? undefined : confined(request.workspace, x.root),
  );
  return request.libraries.map((library, index) => {
    const root = roots[index];
    return root === undefined
      ? { ...library, status: "missing" }
      : { ...library, ...inspectLibrary({ id: library.id, root }) };
  });
}
export async function searchAcrossLibrariesTool(request: {
  workspace: string;
  registry: string;
  projectDir: string;
  query: string;
  limit?: number;
  match?: "any" | "all";
}) {
  const registry = registryPath(request.workspace, request.registry);
  const projectDir = confined(request.workspace, request.projectDir);
  const libraries = resolveLibraryPath({ projectDir, registry });
  return searchAcrossLibraries({ ...request, libraries });
}
export interface AcrossHit extends RetrievalHit {
  readonly libraryId: string;
  readonly qualifiedRef: string;
}
export interface AcrossLibraryReport {
  readonly id: string;
  readonly status: LibraryLocation["status"] | "degraded";
  readonly degraded: readonly DegradedNote[];
  readonly problems: readonly string[];
}
export async function searchAcrossLibraries(
  request: AcrossRequest & {
    readonly query: string;
    readonly limit?: number;
    readonly match?: "any" | "all";
  },
): Promise<{
  status: "ok" | "no_evidence";
  hits: readonly AcrossHit[];
  libraries: readonly AcrossLibraryReport[];
}> {
  if (request.query.trim() === "") throw new Error("query is required");
  if (
    request.limit !== undefined &&
    (!Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 100)
  )
    throw new Error("limit must be 1–100");
  const libraries: AcrossLibraryReport[] = [];
  const hits: AcrossHit[] = [];
  for (const library of checkedLibraries(request)) {
    if (library.status !== "ok" || library.root === undefined) {
      libraries.push({
        id: library.id,
        status: library.status,
        degraded: [],
        problems: library.problems ?? [],
      });
      continue;
    }
    try {
      // Reuse the existing stored-full-text extraction/index path without moving or changing it.
      const result = await retrieveFromLibrary({
        workspace: request.workspace,
        libraryRoot: library.root,
        query: request.query,
        ...(request.limit === undefined ? {} : { limit: request.limit }),
        ...(request.match === undefined ? {} : { match: request.match }),
      });
      libraries.push({
        id: library.id,
        status: result.degraded.length || library.problems?.length ? "degraded" : "ok",
        degraded: result.degraded,
        problems: library.problems ?? [],
      });
      hits.push(
        ...result.hits.map((hit) => ({
          ...hit,
          libraryId: library.id,
          qualifiedRef: qualifyRef(library.id, hit.sourceId),
        })),
      );
    } catch (error) {
      libraries.push({
        id: library.id,
        status: "degraded",
        degraded: [],
        problems: [String(error)],
      });
    }
  }
  // Stable sort preserves path precedence on equal scores and within-library retrieval order.
  hits.sort((a, b) => b.score - a.score);
  const limited = hits.slice(0, request.limit ?? 10);
  return { status: limited.length ? "ok" : "no_evidence", hits: limited, libraries };
}
export function catalogAcrossLibraries(request: AcrossRequest) {
  const libraries = checkedLibraries(request);
  const sources = libraries.flatMap((library) => {
    if (library.status !== "ok" || library.root === undefined) return [];
    const catalog = LibraryCatalog.open(library.root);
    return catalog.state.sources.map((source) => ({
      libraryId: library.id,
      sourceId: source.id,
      qualifiedRef: qualifyRef(library.id, source.id),
      source,
      provenance: catalog.provenance(source.id),
    }));
  });
  const groups = new Map<string, { libraryId: string; sourceId: string }[]>();
  for (const item of sources) {
    const dois = new Set(
      item.source.externalIds
        .filter((x) => x.scheme === "doi")
        .flatMap((x) => {
          const normalized = normalizeIdentifier("doi", x.value);
          return normalized === undefined ? [] : [normalized.value];
        }),
    );
    for (const doi of dois)
      groups.set(doi, [
        ...(groups.get(doi) ?? []),
        { libraryId: item.libraryId, sourceId: item.sourceId },
      ]);
  }
  const equivalent = [...groups]
    .filter(([, members]) => new Set(members.map((x) => x.libraryId)).size > 1)
    .map(([doi, members]) => ({ doi, members }));
  return { viewOnly: true as const, libraries, sources, equivalent };
}
