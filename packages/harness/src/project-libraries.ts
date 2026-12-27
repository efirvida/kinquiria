/** The YAML boundary for project library selection. The library package owns registry/identity only. */

import { isAbsolute, relative, resolve } from "node:path";
import { slashed } from "@kinquiria/core/slashes";
import {
  type LibraryLocation,
  type LibraryPolicy,
  type LibrarySelection,
  listLibraries,
  type RegistryEntry,
  readLegacyLibrarySelection,
  readLibraryManifest,
  readLibraryRegistry,
  resolveLibrarySelection,
  validateLibrarySelection,
} from "@kinquiria/library";
import {
  deriveProject,
  type ProjectDescriptor,
  type ProjectLibrary,
  readProject,
  writeProject,
} from "./project.js";

export const PROJECT_LIBRARY_CONFIGURATION = "project-yaml/1" as const;

const projectRoot = (workspace: string, root: string): string => {
  const path = relative(workspace, root);
  return path !== "" && !path.startsWith("..") && !isAbsolute(path) ? slashed(path) : root;
};

/**
 * The libraries that are inside the project's folder, where the project file says they are. They come before the registry of
 * this computer, which knows one folder for each id: a project that was copied, moved or brought from another computer has its
 * own library inside, and must never be opened with the one of the project it was copied from.
 */
function ownLibraries(workspace: string, descriptor: ProjectDescriptor): RegistryEntry[] {
  return (descriptor.libraries ?? []).flatMap(({ id, root }) => {
    if (root === undefined || projectRoot(workspace, resolve(workspace, root)) !== root) return [];
    const own = resolve(workspace, root);
    try {
      return readLibraryManifest(own)?.id === id ? [{ id, root: own }] : [];
    } catch {
      return [];
    }
  });
}

export function projectLibrarySelection(descriptor: ProjectDescriptor): LibrarySelection {
  const libraries = descriptor.libraries ?? [];
  return validateLibrarySelection({
    resolution: libraries.map((library) => library.id),
    policies: Object.fromEntries(
      libraries
        .filter((library) => library.share !== undefined || library.read_only !== undefined)
        .map((library) => [
          library.id,
          {
            ...(library.share === undefined ? {} : { share: library.share }),
            ...(library.read_only === undefined ? {} : { read_only: library.read_only }),
          },
        ]),
    ),
  });
}

/** Prepare conversion without writing anything. Conflicts must never partially update the file. */
export function migrateProjectLibraries(
  options: { workspace: string; registry?: string },
  descriptor: ProjectDescriptor,
): ProjectDescriptor {
  if (descriptor.library_configuration === PROJECT_LIBRARY_CONFIGURATION) return descriptor;
  const legacy = readLegacyLibrarySelection(options.workspace);
  let libraries = descriptor.libraries;
  if (legacy === undefined && libraries === undefined && options.registry !== undefined) {
    const known = listLibraries(options.registry);
    if (known.length > 0)
      libraries = known.map((library) => ({
        id: library.id,
        ...(library.name === undefined ? {} : { name: library.name }),
        ...(library.root === undefined
          ? {}
          : { root: projectRoot(options.workspace, library.root) }),
      }));
  }
  if (legacy !== undefined) {
    if (
      libraries !== undefined &&
      JSON.stringify(libraries.map((l) => l.id)) !== JSON.stringify(legacy.resolution)
    )
      throw new Error("conflicting library configuration: resolution order differs");
    for (const id of Object.keys(legacy.policies ?? {}))
      if (!legacy.resolution.includes(id))
        throw new Error(`conflicting library configuration: policy for unselected library ${id}`);
    if (libraries === undefined) {
      const known = new Map(
        (options.registry === undefined ? [] : readLibraryRegistry(options.registry)).map((l) => [
          l.id,
          l,
        ]),
      );
      libraries = legacy.resolution.map((id) => {
        const root = known.get(id)?.root;
        return {
          id,
          ...(root === undefined ? {} : { root: projectRoot(options.workspace, root) }),
        };
      });
    }
    libraries = libraries.map((library) => {
      const policy = legacy.policies?.[library.id];
      for (const key of ["share", "read_only"] as const)
        if (
          library[key] !== undefined &&
          policy?.[key] !== undefined &&
          library[key] !== policy[key]
        )
          throw new Error(`conflicting library configuration: ${library.id}.${key} differs`);
      return { ...policy, ...library };
    });
  }
  return {
    ...descriptor,
    library_configuration: PROJECT_LIBRARY_CONFIGURATION,
    ...(libraries === undefined ? {} : { libraries }),
  };
}

function candidate(options: { projectDir: string; registry?: string }): ProjectDescriptor {
  const workspace = options.projectDir;
  return migrateProjectLibraries(
    { workspace, ...(options.registry === undefined ? {} : { registry: options.registry }) },
    readProject(workspace) ??
      deriveProject({
        workspace,
        ...(options.registry === undefined ? {} : { registry: options.registry }),
      }),
  );
}

/** Read a validated candidate without mutation, including policy checks before a rejected write. */
export function readProjectLibraries(options: {
  projectDir: string;
  registry?: string;
}): ProjectDescriptor {
  return candidate(options);
}

/** Resolve without persisting conversion: queries and guards must not rewrite configuration. */
export function resolveProjectLibraryPath(options: {
  projectDir: string;
  registry: string;
}): readonly LibraryLocation[] {
  const descriptor = candidate(options);
  return resolveLibrarySelection({
    ...projectLibrarySelection(descriptor),
    registry: options.registry,
    own: ownLibraries(options.projectDir, descriptor),
  });
}

/** Validate the entire candidate before replacing YAML. Authored metadata and unrelated keys stay. */
export function writeProjectLibraryPath(options: {
  projectDir: string;
  registry: string;
  resolution: readonly string[];
  policies?: Readonly<Record<string, LibraryPolicy>>;
}): readonly LibraryLocation[] {
  const selection = validateLibrarySelection(options);
  for (const id of Object.keys(selection.policies ?? {}))
    if (!selection.resolution.includes(id)) throw new Error(`policy for unselected library ${id}`);
  const descriptor = candidate(options);
  const previous = new Map((descriptor.libraries ?? []).map((l) => [l.id, l]));
  const locations = resolveLibrarySelection({
    ...selection,
    registry: options.registry,
    own: ownLibraries(options.projectDir, descriptor),
  });
  const libraries: ProjectLibrary[] = locations.map((location) => {
    const before = previous.get(location.id);
    const { share: _share, read_only: _readOnly, ...metadata } = before ?? { id: location.id };
    const root = location.root;
    return {
      ...metadata,
      ...(before?.root !== undefined || root === undefined
        ? {}
        : { root: projectRoot(options.projectDir, root) }),
      ...(before?.name !== undefined || location.name === undefined ? {} : { name: location.name }),
      ...selection.policies?.[location.id],
    };
  });
  writeProject(options.projectDir, { ...descriptor, libraries });
  return locations;
}

/**
 * Refuse a write into a library that the project's path marks read-only (ADR-0009, ADR-0038 decision 3).
 * The library is found by the id in its manifest; one the path does not name has no policy to break.
 */
export function assertLibraryWritable(workspace: string, libraryRoot: string): void {
  const id = readLibraryManifest(libraryRoot)?.id;
  if (id === undefined) return;
  const library = (readProjectLibraries({ projectDir: workspace }).libraries ?? []).find(
    (candidate) => candidate.id === id,
  );
  if (library?.read_only === true) throw new Error(`library ${id} is read-only`);
}
