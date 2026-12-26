/** Named-library metadata and resolution. Existing unnamed libraries need no manifest. */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { layoutPath } from "@kinquiria/core";
import { loadCatalogState } from "./catalog.js";

export interface LibraryManifest {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
}
export interface RegistryEntry {
  readonly id: string;
  readonly root: string;
}
export interface LibraryPolicy {
  readonly share?: "never" | "group" | "user" | "public";
  readonly read_only?: boolean;
}
export interface LibraryLocation {
  readonly id: string;
  readonly root?: string;
  readonly name?: string;
  readonly status: "ok" | "missing" | "id_mismatch" | "unnamed";
  readonly sourceCount?: number;
  readonly policy?: LibraryPolicy;
  readonly problems?: readonly string[];
}
function validId(id: unknown): asserts id is string {
  if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(id))
    throw new Error("invalid library id");
}
function validName(name: unknown): asserts name is string {
  if (typeof name !== "string" || name.trim() === "") throw new Error("library name is required");
}
function json(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function save(path: string, value: unknown, exclusive = false): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { flag: exclusive ? "wx" : "w" });
}
export function readLibraryManifest(root: string): LibraryManifest | undefined {
  const path = join(root, "library.json");
  if (!existsSync(path)) return undefined;
  const value = json(path);
  if (!object(value)) throw new Error("invalid library manifest");
  validId(value.id);
  validName(value.name);
  if (typeof value.createdAt !== "string" || !Number.isFinite(Date.parse(value.createdAt)))
    throw new Error("invalid manifest createdAt");
  return { id: value.id, name: value.name, createdAt: value.createdAt };
}
export function createLibrary(request: {
  root: string;
  id: string;
  name: string;
  ts: string;
}): LibraryManifest {
  validId(request.id);
  validName(request.name);
  if (!Number.isFinite(Date.parse(request.ts))) throw new Error("invalid manifest timestamp");
  if (existsSync(join(request.root, "library.json")))
    throw new Error("library manifest already exists; id is immutable");
  const manifest = { id: request.id, name: request.name, createdAt: request.ts };
  mkdirSync(join(request.root, "library"), { recursive: true });
  save(join(request.root, "library.json"), manifest, true);
  return manifest;
}
export function renameLibrary(request: { root: string; name: string }): LibraryManifest {
  validName(request.name);
  const previous = readLibraryManifest(request.root);
  if (previous === undefined) throw new Error("library manifest is required");
  const manifest = { ...previous, name: request.name };
  save(join(request.root, "library.json"), manifest);
  return manifest;
}
/** Read metadata only, so boundary adapters can validate every root before traversing catalogs. */
export function readLibraryRegistry(registry: string): readonly RegistryEntry[] {
  if (!existsSync(registry)) return [];
  const value = json(registry);
  if (!object(value) || !Array.isArray(value.libraries))
    throw new Error("invalid library registry");
  const seen = new Set<string>();
  return value.libraries.map((entry: unknown) => {
    if (!object(entry)) throw new Error("invalid library registry entry");
    validId(entry.id);
    if (typeof entry.root !== "string" || entry.root.trim() === "" || seen.has(entry.id))
      throw new Error("invalid or duplicate library registry entry");
    seen.add(entry.id);
    return { id: entry.id, root: resolve(dirname(registry), entry.root) };
  });
}
export function registerLibrary(request: { registry: string; root: string }): void {
  const root = resolve(request.root);
  const manifest = readLibraryManifest(root);
  if (
    manifest === undefined ||
    !existsSync(join(root, "library")) ||
    !statSync(join(root, "library")).isDirectory()
  )
    throw new Error("an existing named library is required");
  const entries = readLibraryRegistry(request.registry);
  const existing = entries.find((x) => x.id === manifest.id);
  if (existing !== undefined) {
    if (existing.root !== root)
      throw new Error(`library id ${manifest.id} already registered at another root`);
    return;
  }
  save(request.registry, { libraries: [...entries, { id: manifest.id, root }] });
}
export function unregisterLibrary(request: { registry: string; id: string }): void {
  validId(request.id);
  const entries = readLibraryRegistry(request.registry);
  if (!entries.some((x) => x.id === request.id)) return;
  save(request.registry, { libraries: entries.filter((x) => x.id !== request.id) });
}
export function inspectLibrary(entry: RegistryEntry): LibraryLocation {
  if (
    !existsSync(join(entry.root, "library")) ||
    !statSync(join(entry.root, "library")).isDirectory()
  )
    return { ...entry, status: "missing" };
  let manifest: LibraryManifest | undefined;
  try {
    manifest = readLibraryManifest(entry.root);
  } catch (error) {
    return { ...entry, status: "id_mismatch", problems: [String(error)] };
  }
  if (manifest === undefined) return { ...entry, status: "unnamed" };
  if (manifest.id !== entry.id) return { ...entry, name: manifest.name, status: "id_mismatch" };
  const catalog = loadCatalogState(entry.root);
  return {
    ...entry,
    name: manifest.name,
    status: "ok",
    sourceCount: catalog.state.sources.length,
    problems: catalog.problems,
  };
}
export function listLibraries(registry: string): readonly LibraryLocation[] {
  return readLibraryRegistry(registry).map(inspectLibrary);
}
export interface LibrarySelection {
  readonly resolution: readonly string[];
  readonly policies?: Readonly<Record<string, LibraryPolicy>>;
}

/** Shared validation for legacy JSON and the project descriptor's boundary adapter. */
export function validateLibrarySelection(value: unknown): LibrarySelection {
  if (!object(value) || !Array.isArray(value.resolution))
    throw new Error("invalid library resolution path");
  if (value.policies !== undefined && !object(value.policies))
    throw new Error("invalid library policies");
  const policies = (value.policies ?? {}) as Record<string, unknown>;
  for (const [id, policy] of Object.entries(policies)) {
    validId(id);
    if (
      !object(policy) ||
      (policy.share !== undefined &&
        (typeof policy.share !== "string" ||
          !["never", "group", "user", "public"].includes(policy.share))) ||
      (policy.read_only !== undefined && typeof policy.read_only !== "boolean")
    )
      throw new Error("invalid library policy");
  }
  const seen = new Set<string>();
  for (const id of value.resolution) {
    validId(id);
    if (seen.has(id)) throw new Error("duplicate library in resolution path");
    seen.add(id);
  }
  return value as unknown as LibrarySelection;
}

/** Explicit compatibility reader, not an ongoing project configuration authority. */
export function readLegacyLibrarySelection(projectDir: string): LibrarySelection | undefined {
  const path = layoutPath(projectDir, "librarySelection");
  return existsSync(path) ? validateLibrarySelection(json(path)) : undefined;
}

/** Resolve already-validated selection metadata: the project's `own` libraries, by id, and then the user registry. */
export function resolveLibrarySelection(
  request: LibrarySelection & {
    registry: string;
    own?: readonly RegistryEntry[];
  },
): readonly LibraryLocation[] {
  const selection = validateLibrarySelection(request);
  const entries = new Map(
    [...readLibraryRegistry(request.registry), ...(request.own ?? [])].map((x) => [x.id, x]),
  );
  return selection.resolution.map((id) => {
    const entry = entries.get(id);
    const library: LibraryLocation =
      entry === undefined ? { id, status: "missing" } : inspectLibrary(entry);
    return {
      ...library,
      ...(selection.policies?.[id] === undefined ? {} : { policy: selection.policies[id] }),
    };
  });
}
/** Legacy compatibility API. Live project consumers use the harness's YAML adapter. */
export function resolveLibraryPath(request: {
  projectDir: string;
  registry: string;
}): readonly LibraryLocation[] {
  const selection = readLegacyLibrarySelection(request.projectDir);
  return selection === undefined
    ? []
    : resolveLibrarySelection({ ...selection, registry: request.registry });
}
/**
 * Legacy compatibility writer: replace the project's library selection file atomically. The candidate is written to a scratch
 * directory beside the target and read back through `resolveLibraryPath`, so a path that
 * does not validate never replaces a good one. Returns the resolved path.
 */
export function writeLibraryPath(request: {
  projectDir: string;
  registry: string;
  resolution: readonly string[];
  policies?: Readonly<Record<string, LibraryPolicy>>;
}): readonly LibraryLocation[] {
  mkdirSync(request.projectDir, { recursive: true });
  const scratch = mkdtempSync(join(request.projectDir, ".libraries-"));
  try {
    const staged = layoutPath(scratch, "librarySelection");
    mkdirSync(dirname(staged), { recursive: true });
    save(staged, {
      resolution: request.resolution,
      ...(request.policies === undefined ? {} : { policies: request.policies }),
    });
    resolveLibraryPath({ projectDir: scratch, registry: request.registry });
    const target = layoutPath(request.projectDir, "librarySelection");
    mkdirSync(dirname(target), { recursive: true });
    renameSync(staged, target);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  return resolveLibraryPath({ projectDir: request.projectDir, registry: request.registry });
}
export function qualifyRef(libraryId: string, sourceId: string): string {
  validId(libraryId);
  if (typeof sourceId !== "string" || sourceId === "") throw new Error("source id is required");
  return `${libraryId}:${sourceId}`;
}
export function parseQualifiedRef(ref: string): { libraryId: string; sourceId: string } {
  const separator = ref.indexOf(":");
  if (separator < 1 || separator === ref.length - 1) throw new Error("invalid qualified reference");
  const libraryId = ref.slice(0, separator);
  validId(libraryId);
  return { libraryId, sourceId: ref.slice(separator + 1) };
}
