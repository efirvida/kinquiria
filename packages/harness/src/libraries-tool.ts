/** Workspace-confined management and view-only federation. No existing source ids are changed. */

import { resolve } from "node:path";
import {
  type CitedWork,
  createLibrary,
  DEFAULT_PASSAGES,
  type DegradedNote,
  type IndexedHit,
  inspectLibrary,
  LibraryCatalog,
  type LibraryLocation,
  listLibraries,
  memorySourceStore,
  normalizeIdentifier,
  qualifyRef,
  readLibraryManifest,
  readLibraryRegistry,
  registerLibrary,
  renameLibrary,
  type SourceQuery,
  type VectorEngine,
  varied,
} from "@kinquiria/library";
import { assertLedgerTree, LIBRARY_REGISTRY_ENV, workspacePath } from "./pdf.js";
import { resolveProjectLibraryPath } from "./project-libraries.js";
import { type RetrievalServiceOptions, retrieveFromLibraryIndexed } from "./retrieval-service.js";
import { WRITE_ACTOR, type WriteContext } from "./write-tools.js";

/** The root of a library as it is read or written: inside what the project may use, with no symlink under it. */
export function confinedLibraryRoot(workspace: string, path: string, reading = false): string {
  const root = workspacePath(workspace, path);
  assertLedgerTree(workspace, root, { reading });
  return root;
}
function registryPath(workspace: string, path?: string): string {
  const shared = process.env[LIBRARY_REGISTRY_ENV];
  const wanted = path ?? shared;
  if (!wanted)
    throw new Error(
      "no library registry: this session was not started by the workbench, and no registry was given",
    );
  // The registry the workbench shares lives outside the project; any other must be inside it.
  const registry =
    shared && resolve(workspace, wanted) === resolve(shared)
      ? resolve(shared)
      : workspacePath(workspace, wanted);
  // Inspect metadata first; never traverse a registry-supplied root before checking containment.
  for (const entry of readLibraryRegistry(registry))
    confinedLibraryRoot(workspace, entry.root, true);
  return registry;
}
export function listLibrariesTool(request: { workspace: string; registry?: string }) {
  return listLibraries(registryPath(request.workspace, request.registry));
}
export function createLibraryTool(
  request: { workspace: string; libraryRoot: string; id: string; name: string },
  context: Pick<WriteContext, "now">,
) {
  const root = confinedLibraryRoot(request.workspace, request.libraryRoot);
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
  registry?: string;
}) {
  const root = confinedLibraryRoot(request.workspace, request.libraryRoot);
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
  const root = confinedLibraryRoot(request.workspace, request.libraryRoot);
  if (
    !(await context.ui.confirm(
      "Rename library?",
      `${root}\nNew display name: ${request.name}\nThe library id stays unchanged.`,
    ))
  )
    return { status: "declined" as const, actor: WRITE_ACTOR };
  // Recheck paths after the asynchronous human gate, before writing.
  confinedLibraryRoot(request.workspace, root);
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
    x.root === undefined ? undefined : confinedLibraryRoot(request.workspace, x.root, true),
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
  registry?: string;
  projectDir: string;
  query: string;
  queries?: readonly string[];
  languages?: readonly string[];
  limit?: number;
  match?: "any" | "all";
  cited?: boolean;
  /**
   * Only these libraries of the path (ids). Not part of the tool's schema: a grounded session sets it
   * from its scope before the tool runs (extensions' `tool_call` hook in grounded.ts), so the agent cannot name others.
   */
  libraries?: readonly string[];
}) {
  const registry = registryPath(request.workspace, request.registry);
  const projectDir = confinedLibraryRoot(request.workspace, request.projectDir);
  const path = resolveProjectLibraryPath({ projectDir, registry });
  const wanted = request.libraries;
  const libraries =
    wanted === undefined ? path : path.filter((library) => wanted.includes(library.id));
  return searchAcrossLibraries({ ...request, libraries, once: true });
}
export interface AcrossHit extends IndexedHit {
  readonly libraryId: string;
  readonly qualifiedRef: string;
  /** With `once`: the same passage of the same work in other libraries, by its reference there. */
  readonly also?: readonly string[];
}
export interface AcrossLibraryReport {
  readonly id: string;
  readonly status: LibraryLocation["status"] | "degraded";
  readonly degraded: readonly DegradedNote[];
  readonly problems: readonly string[];
  /** How the library was searched; absent when it was not (missing, or failed). */
  readonly vectorEngine?: VectorEngine;
}
export async function searchAcrossLibraries(
  request: AcrossRequest & {
    readonly query: string;
    readonly queries?: readonly string[];
    readonly languages?: readonly string[];
    readonly limit?: number;
    readonly match?: "any" | "all";
    readonly cited?: boolean;
    /** A passage that several of the libraries hold is given once, so that it does not take the place of another. */
    readonly once?: boolean;
  },
  options: RetrievalServiceOptions = {},
): Promise<{
  status: "ok" | "no_evidence";
  hits: readonly AcrossHit[];
  libraries: readonly AcrossLibraryReport[];
  /** The languages the searched libraries hold, summed, most sources first. */
  languages: { language: string; sources: number }[];
  /** Works that the sources of these libraries cite and that may have what they do not say. */
  cited?: readonly (CitedWork & { readonly libraryId: string })[];
}> {
  if (request.query.trim() === "") throw new Error("query is required");
  if (
    request.limit !== undefined &&
    (!Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 100)
  )
    throw new Error("limit must be 1–100");
  const libraries: AcrossLibraryReport[] = [];
  const hits: { hit: AcrossHit; rank: number }[] = [];
  const languages = new Map<string, number>();
  const cited: (CitedWork & { libraryId: string })[] = [];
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
      // Each library has its own persisted index (retrieval-service keys it by library id and root).
      const result = await retrieveFromLibraryIndexed(
        {
          workspace: request.workspace,
          libraryRoot: library.root,
          query: request.query,
          ...(request.queries === undefined ? {} : { queries: request.queries }),
          ...(request.languages === undefined ? {} : { languages: request.languages }),
          ...(request.limit === undefined ? {} : { limit: request.limit }),
          ...(request.match === undefined ? {} : { match: request.match }),
          ...(request.cited === undefined ? {} : { cited: request.cited }),
        },
        options,
      );
      cited.push(...(result.cited ?? []).map((work) => ({ ...work, libraryId: library.id })));
      for (const { language, sources } of result.libraryLanguages)
        languages.set(language, (languages.get(language) ?? 0) + sources);
      libraries.push({
        id: library.id,
        status: result.degraded.length || library.problems?.length ? "degraded" : "ok",
        degraded: result.degraded,
        problems: library.problems ?? [],
        vectorEngine: result.vectorEngine,
      });
      hits.push(
        ...result.hits.map((hit, rank) => ({
          hit: {
            ...hit,
            libraryId: library.id,
            qualifiedRef: qualifyRef(library.id, hit.sourceId),
          },
          rank,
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
  // A score by meaning and one by words are not on one scale: when a library has no vectors yet, its best passage is beside
  // the best of the others and not after all of them. The sort is stable: with a tie, the order of the path.
  const ways = new Set(
    libraries.flatMap(({ vectorEngine }) =>
      vectorEngine === undefined ? [] : [vectorEngine === "none"],
    ),
  );
  hits.sort(
    ways.size > 1
      ? (a, b) => Number(a.hit.weak) - Number(b.hit.weak) || a.rank - b.rank
      : (a, b) => b.hit.score - a.hit.score,
  );
  const joined = hits.map(({ hit }) => hit);
  const limited = varied(
    request.once ? eachOnce(joined) : joined,
    request.limit ?? DEFAULT_PASSAGES,
    ({ qualifiedRef }) => qualifiedRef,
  );
  return {
    status: limited.length ? "ok" : "no_evidence",
    hits: limited,
    ...(cited.length === 0 ? {} : { cited: cited.slice(0, 5) }),
    libraries,
    languages: [...languages]
      .map(([language, sources]) => ({ language, sources }))
      .sort((a, b) => b.sources - a.sources || (a.language < b.language ? -1 : 1)),
  };
}
/** The passages with those that say the same words left out, named in the one that stays: the first. */
function eachOnce(hits: readonly AcrossHit[]): AcrossHit[] {
  const first = new Map<string, { hit: AcrossHit; also: string[] }>();
  for (const hit of hits) {
    const held = first.get(hit.text);
    if (held === undefined) first.set(hit.text, { hit, also: [] });
    else if (held.hit.libraryId !== hit.libraryId && !held.also.includes(hit.qualifiedRef))
      held.also.push(hit.qualifiedRef);
  }
  return [...first.values()].map(({ hit, also }) => (also.length === 0 ? hit : { ...hit, also }));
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

/**
 * Fill what the session already knows (ADR-0025), so the agent never asks the person for a path:
 * the workspace is the session's project directory, the registry is the one the workbench shares,
 * the project directory is the workspace, and the library is the project's only one. With several
 * libraries and none named, the error lists them so the agent can choose, or search across them.
 */
export function sessionLibraryDefaults<T extends Record<string, unknown>>(
  params: T,
  cwd: string | undefined,
  needs: { readonly libraryRoot?: boolean } = {},
): T & { workspace: string } {
  const workspace = typeof params.workspace === "string" ? params.workspace : cwd;
  if (!workspace) throw new Error("no workspace: this session has no project directory");
  const filled: Record<string, unknown> = { ...params, workspace };
  if (needs.libraryRoot && typeof params.libraryRoot !== "string") {
    const registry = registryPath(workspace, params.registry as string | undefined);
    const path = resolveProjectLibraryPath({ projectDir: workspace, registry });
    const choices = path.filter(
      (library) => library.root !== undefined && library.status !== "missing",
    );
    if (choices.length === 0)
      throw new Error(
        "this project has no library yet; a person can create or add one in Libraries",
      );
    if (choices.length > 1)
      throw new Error(
        `this project has several libraries; pass libraryRoot, or use library_search_across. Libraries: ${choices.map((c) => `${c.id} (${c.name ?? c.id}) at ${c.root}`).join("; ")}`,
      );
    filled.libraryRoot = choices[0]?.root;
  }
  return filled as T & { workspace: string };
}

/**
 * Questions about the project's sources (ADR-0027): every usable library on the project's path,
 * or the one named, behind the validating query port. Missing libraries are reported, not hidden.
 */
export function querySourcesTool(request: {
  workspace: string;
  registry?: string;
  libraryRoot?: string;
  query: SourceQuery;
}) {
  let libraries: { id: string; root: string }[];
  const problems: string[] = [];
  if (request.libraryRoot !== undefined) {
    const root = confinedLibraryRoot(request.workspace, request.libraryRoot);
    libraries = [{ id: readLibraryManifest(root)?.id ?? "library", root }];
  } else {
    const registry = registryPath(request.workspace, request.registry);
    const all = resolveProjectLibraryPath({ projectDir: request.workspace, registry });
    libraries = [];
    for (const library of all)
      if (library.root === undefined || library.status === "missing")
        problems.push(`${library.id}: ${library.status}`);
      else
        libraries.push({
          id: library.id,
          root: confinedLibraryRoot(request.workspace, library.root),
        });
  }
  const store = memorySourceStore(
    libraries.map((library) => ({ id: library.id, catalog: LibraryCatalog.open(library.root) })),
  );
  return {
    ...store.query(request.query),
    libraries: libraries.map((library) => library.id),
    ...(problems.length > 0 ? { problems } : {}),
  };
}
