import { existsSync, readdirSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { personActorId } from "@kinquiria/core/person";
import {
  confinedLibraryRoot,
  createLibraryTool,
  LIBRARY_ROOTS_ENV,
  libraryIndexStatus,
  readProject,
  readProjectLibraries,
  rebuildLibraryIndex,
  renameLibraryTool,
  resolveProjectLibraryPath,
  writeProjectLibraryPath,
} from "@kinquiria/harness";
import {
  copyIntoLibrary,
  inboxEffectiveFields,
  inboxRecords,
  inspectLibrary,
  LibraryCatalog,
  type LibraryLocation,
  loadLibraryState,
  parseQualifiedRef,
  qualifyRef,
  readLibraryManifest,
  readLibraryRegistry,
  registerLibrary,
  unregisterLibrary,
} from "@kinquiria/library";
import { domain, domainAsync, InvalidParams, refusal } from "./errors.js";
import {
  type IdentifierHolder,
  type IdentifierScheme,
  IMPORT_ACTOR,
  identifierKey,
  type LibraryServiceOptions,
  type Opened,
  refused,
  usable,
} from "./library-common.js";
import type { LibraryScope } from "./library-scope.js";
import type { Methods } from "./methods.js";

export const DEFAULT_LIBRARY_ID = "default";

const DEFAULT_LIBRARY_NAME = "Library";

/** A library id from its name: lower case letters, digits and hyphens, never empty. */
const slugOf = (name: string): string =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "library";

/** Where the libraries of a project are: the ones it names, the ones this computer knows, and what is done to a library as a whole. */
export function createLibraryShelves(options: LibraryServiceOptions) {
  const workspace = options.projectDir;
  /** The person at the keyboard, as the Keywords view names them (ADR-0011). */
  const person = personActorId();

  /**
   * The library folders outside the project that the harness may open: the home of new libraries and
   * every registered one. The harness reads this list from the environment on each call, in the app's
   * process, so the agent's tools and the app's own methods see the same libraries.
   */
  const shareRoots = () => {
    const roots = new Set<string>([resolve(options.libraryHome)]);
    for (const entry of readLibraryRegistry(options.registry))
      if (entry.root) roots.add(resolve(entry.root));
    process.env[LIBRARY_ROOTS_ENV] = [...roots].join(delimiter);
  };
  shareRoots();

  /** An id nobody in the registry, the path or the folder of new libraries already has. */
  const freshId = (name: string): string => {
    const taken = new Set([
      ...readLibraryRegistry(options.registry).map((entry) => entry.id),
      ...pathState().path.map((location) => location.id),
    ]);
    const base = slugOf(name);
    for (let n = 1; ; n++) {
      const id = n === 1 ? base : `${base}-${n}`;
      if (!taken.has(id) && !existsSync(join(options.libraryHome, id))) return id;
    }
  };

  /** The harness's own confinement check, applied to a registry-supplied root before it is read. */
  function confined(location: LibraryLocation): LibraryLocation {
    if (location.root === undefined) return location;
    try {
      confinedLibraryRoot(workspace, location.root, true);
      return location;
    } catch (error) {
      return {
        id: location.id,
        ...(location.name === undefined ? {} : { name: location.name }),
        status: "missing",
        problems: [error instanceof Error ? error.message : String(error)],
      };
    }
  }

  function defaultLocation(): LibraryLocation {
    const root = resolve(workspace, options.defaultLibraryRoot);
    const inspected = inspectLibrary({ id: DEFAULT_LIBRARY_ID, root });
    if (inspected.status === "unnamed") {
      return {
        ...inspected,
        name: DEFAULT_LIBRARY_NAME,
        sourceCount: LibraryCatalog.open(root).state.sources.length,
      };
    }
    return inspected;
  }

  /**
   * The library every project has (ADR-0067) is made, empty and with the name of the project, when a project that names no
   * library is prepared and has none: what a person adds has a place without their making one. A folder that holds a library
   * without a name is an old project's, and stays as it is. Where nothing can be written, the project opens without one.
   */
  function makeDefault(): void {
    const root = resolve(workspace, options.defaultLibraryRoot);
    if (!pathState().defaultUnnamed) return;
    try {
      let id = readLibraryManifest(root)?.id;
      if (id === undefined) {
        if (existsSync(root)) return;
        const name = readProject(workspace)?.project.title ?? DEFAULT_LIBRARY_NAME;
        id = freshId(name);
        createLibraryTool({ workspace, libraryRoot: root, id, name }, { now: options.now });
      }
      registerLibrary({ registry: options.registry, root });
      writeProjectLibraryPath({
        projectDir: workspace,
        registry: options.registry,
        resolution: [id],
      });
      shareRoots();
    } catch {
      // The page of libraries says that there is none, and offers to make one.
    }
  }

  async function indexOf(rebuild: boolean): Promise<Methods["settings.index"]["result"]> {
    const only = pathState().path.find(usable);
    if (only === undefined)
      return { status: "not_available", reason: "No library is available to index." };
    const request = { workspace, libraryRoot: only.root };
    return domainAsync(async () => {
      if (rebuild) await rebuildLibraryIndex(request);
      const support = options.embedding;
      const { vectors, ...status } = await libraryIndexStatus(
        request,
        support === undefined ? {} : { provider: support.provider() },
      );
      if (rebuild) options.changed(only.id);
      const runtime = support === undefined ? undefined : await support.runtime();
      return {
        status: "available" as const,
        libraryId: only.id,
        ...status,
        embedding: {
          model: vectors.model,
          state: vectors.state,
          embedded: vectors.embedded,
          chunks: status.chunks,
          modelInstalled: support?.installed() ?? false,
          runtimeAvailable: runtime?.available ?? false,
        },
      };
    });
  }

  function pathState(): { path: readonly LibraryLocation[]; defaultUnnamed: boolean } {
    const descriptor = readProjectLibraries({ projectDir: workspace, registry: options.registry });
    if (descriptor.libraries !== undefined) {
      return {
        path: resolveProjectLibraryPath({ projectDir: workspace, registry: options.registry }).map(
          confined,
        ),
        defaultUnnamed: false,
      };
    }
    return { path: [confined(defaultLocation())], defaultUnnamed: true };
  }

  const registered = (): readonly LibraryLocation[] =>
    readLibraryRegistry(options.registry).map((entry) => confined(inspectLibrary(entry)));

  /** The library, when it can be written to. */
  function writable(libraryId: string) {
    const location = find(libraryId);
    if (!usable(location)) throw refusal("rejected", "the library is not available");
    if (location.policy?.read_only === true)
      throw refusal("read_only_library", "library {libraryId} is read-only", { libraryId });
    return location;
  }

  /** The source a qualified reference names, in a library that can be opened. */
  function editable(qualifiedRef: string) {
    let ref: ReturnType<typeof parseQualifiedRef>;
    try {
      ref = parseQualifiedRef(qualifiedRef);
    } catch {
      throw new InvalidParams("params.qualifiedRef: expected <library>:<source>");
    }
    const opened = open(find(ref.libraryId));
    const source = opened?.catalog.source(ref.sourceId);
    if (opened === undefined || source === undefined)
      throw refusal("not_found", "unknown source: {qualifiedRef}", { qualifiedRef });
    return { opened, source, ref };
  }

  function find(libraryId: string): LibraryLocation {
    const found =
      pathState().path.find((x) => x.id === libraryId) ??
      registered().find((x) => x.id === libraryId);
    if (found === undefined)
      throw refusal("not_found", "unknown library: {libraryId}", { libraryId });
    return found;
  }

  const refuseReadOnly = (location: LibraryLocation, what: "leave it" | "be deleted"): void => {
    if (location.policy?.read_only !== true) return;
    const values = { libraryId: location.id };
    throw what === "leave it"
      ? refusal(
          "read_only_library",
          "library {libraryId} is read-only: its references cannot leave it. Copy the reference into a library you can write to, and work on the copy",
          values,
        )
      : refusal(
          "read_only_library",
          "library {libraryId} is read-only: its references cannot be deleted. Copy the reference into a library you can write to, and work on the copy",
          values,
        );
  };

  const open = (location: LibraryLocation): Opened | undefined =>
    usable(location) ? { location, catalog: LibraryCatalog.open(location.root) } : undefined;

  const name = ({ location }: { readonly location: LibraryLocation }) =>
    location.name ?? location.id;

  const openPath = (): Opened[] =>
    pathState().path.flatMap((location) => {
      const opened = open(location);
      return opened === undefined ? [] : [opened];
    });

  function target(libraryId: string): { location: LibraryLocation & { root: string } } {
    const location = find(libraryId);
    if (!usable(location)) throw refusal("rejected", "the library is not available");
    return { location };
  }

  const toLocation = (
    location: LibraryLocation,
  ): Methods["library.libraries"]["result"]["path"][number] => ({
    id: location.id,
    status: location.status,
    ...(location.root === undefined ? {} : { root: location.root }),
    ...(location.name === undefined ? {} : { name: location.name }),
    ...(location.sourceCount === undefined ? {} : { sourceCount: location.sourceCount }),
    ...(location.policy === undefined ? {} : { policy: location.policy }),
    ...(location.problems === undefined ? {} : { problems: [...location.problems] }),
  });

  /**
   * The record that already holds a DOI or ISBN: a source of a usable library (named by the library and its
   * qualified reference), else another waiting document (named by the Documents to review page and its id).
   * `self` is the document being edited, which never collides with itself.
   */
  function identifierHolder(
    scheme: IdentifierScheme,
    value: string,
    self: string,
    except: readonly string[] = [],
  ): IdentifierHolder | undefined {
    const key = identifierKey(scheme, value);
    const seen = new Set<string>();
    for (const location of [...pathState().path, ...registered()]) {
      if (seen.has(location.id)) continue;
      seen.add(location.id);
      if (!usable(location)) continue;
      for (const { source } of loadLibraryState(location.root).sources) {
        const held = source.externalIds.some(
          (assertion) =>
            assertion.scheme === scheme && identifierKey(scheme, assertion.value) === key,
        );
        if (held && !except.includes(qualifyRef(location.id, source.id)))
          return {
            label: location.name ?? location.id,
            ref: qualifyRef(location.id, source.id),
            waiting: false,
          };
      }
    }
    for (const record of inboxRecords(workspace)) {
      if (record.document.id === self || record.promotion !== undefined) continue;
      const held = inboxEffectiveFields(record)[scheme];
      if (typeof held === "string" && identifierKey(scheme, held) === key)
        return { label: "Documents to review", ref: record.document.id, waiting: true };
    }
    return undefined;
  }

  return {
    editable,
    find,
    freshId,
    identifierHolder,
    name,
    open,
    openPath,
    pathState,
    person,
    refuseReadOnly,
    slugOf,
    usable: (libraryId: string) => target(libraryId).location,
    workspace,
    writable,
    methods: {
      /** The libraries on the path that are open, in path order: each may hold a ledger (ADR-0016). */
      ledgers(): { id: string; root: string; readOnly: boolean }[] {
        return pathState()
          .path.filter(usable)
          .map(({ id, root, policy }) => ({ id, root, readOnly: policy?.read_only === true }));
      },
      ledgerRoots(): string[] {
        return this.ledgers().map(({ root }) => root);
      },
      libraries: (): Methods["library.libraries"]["result"] => {
        const { path, defaultUnnamed } = pathState();
        return {
          path: path.map(toLocation),
          registered: registered().map(toLocation),
          defaultUnnamed,
        };
      },

      /** The ref a reference is shown under: its own, or the one of the reference it was joined with. */
      currentRef(qualifiedRef: string): string {
        try {
          const { libraryId, sourceId } = parseQualifiedRef(qualifiedRef);
          const opened = open(find(libraryId));
          return opened === undefined
            ? qualifiedRef
            : qualifyRef(libraryId, opened.catalog.resolve(sourceId));
        } catch {
          return qualifiedRef;
        }
      },
      /** Every ref a reference is known by: its own first, then the ones of the references joined with it. */
      refsOf(qualifiedRef: string): string[] {
        const { opened, source } = editable(qualifiedRef);
        return opened.catalog.idsOf(source.id).map((id) => qualifyRef(opened.location.id, id));
      },

      savePath: (params: Methods["library.path.save"]["params"]) =>
        domain(() => {
          const path = writeProjectLibraryPath({
            projectDir: workspace,
            registry: options.registry,
            resolution: params.resolution,
            ...(params.policies === undefined ? {} : { policies: params.policies }),
          })
            .map(confined)
            .map(toLocation);
          options.changed(params.resolution[0] ?? DEFAULT_LIBRARY_ID);
          return { path };
        }),

      makeDefault,

      create: (params: Methods["library.create"]["params"]) =>
        domain(() => {
          // The person gives a name; the id and the folder are ours: the id is made from the name and is
          // unique among the libraries this person has, the folder is under the shared home of libraries.
          const id = params.id ?? freshId(params.name);
          const root = params.root ?? join(options.libraryHome, id);
          const created = createLibraryTool(
            { workspace, libraryRoot: root, id, name: params.name },
            { now: options.now },
          );
          options.changed(created.manifest.id);
          return {
            id: created.manifest.id,
            name: created.manifest.name,
            root: resolve(workspace, root),
          };
        }),

      register: (params: Methods["library.register"]["params"]) =>
        domain(() => {
          // A person chose this folder, in this project or anywhere else: it only has to be a library.
          const root = resolve(workspace, params.root);
          const manifest = readLibraryManifest(root);
          if (manifest === undefined) throw new Error("an existing named library is required");
          registerLibrary({ registry: options.registry, root });
          shareRoots();
          options.changed(manifest.id);
          return { id: manifest.id, name: manifest.name };
        }),

      inspect: (params: Methods["library.inspect"]["params"]) =>
        domain((): Methods["library.inspect"]["result"] => {
          const root = resolve(workspace, params.root);
          const pdfs = readdirSync(root).some((name) => name.toLowerCase().endsWith(".pdf"));
          const manifest = readLibraryManifest(root);
          return manifest === undefined
            ? { library: false, pdfs }
            : {
                library: true,
                pdfs,
                id: manifest.id,
                name: manifest.name,
                sourceCount: LibraryCatalog.open(root).state.sources.length,
              };
        }),

      unregister: (params: Methods["library.unregister"]["params"]) =>
        domain(() => {
          const present = readLibraryRegistry(options.registry).some((x) => x.id === params.id);
          unregisterLibrary({ registry: options.registry, id: params.id });
          shareRoots();
          if (present) options.changed(params.id);
          return { id: params.id };
        }),

      rename: (params: Methods["library.rename"]["params"]) =>
        domainAsync(async () => {
          if (params.confirmed !== true)
            throw refusal("confirmation_required", "renaming a library needs confirmation");
          const { location } = target(params.id);
          // The person already confirmed in the UI; the harness gate is told so, once.
          const renamed = await renameLibraryTool(
            { workspace, libraryRoot: location.root, name: params.name },
            { ui: { hasUI: true, confirm: async () => true }, now: options.now },
          );
          if (renamed.status !== "renamed") throw new Error("the rename was not applied");
          options.changed(params.id);
          return { id: params.id, name: renamed.manifest.name };
        }),

      /**
       * Copy a source into another library: a new source there, with provenance. The refusals are
       * decided here, before anything is written.
       */
      copy: (params: Methods["library.copy"]["params"]) =>
        domainAsync(async () => {
          let ref: ReturnType<typeof parseQualifiedRef>;
          try {
            ref = parseQualifiedRef(params.qualifiedRef);
          } catch {
            throw new InvalidParams("params.qualifiedRef: expected <library>:<source>");
          }
          const from = find(ref.libraryId);
          const to = find(params.targetLibraryId);
          if (!usable(from) || !usable(to))
            throw refusal("rejected", "the library is not available");
          if (open(from)?.catalog.source(ref.sourceId) === undefined)
            throw refusal("not_found", "unknown source: {qualifiedRef}", {
              qualifiedRef: params.qualifiedRef,
            });
          if (from.id === to.id || from.root === to.root)
            throw refusal(
              "rejected",
              "the target is the same library; a copy goes into another library",
            );
          if (to.policy?.read_only === true)
            throw refusal("read_only_library", "library {libraryId} is read-only", {
              libraryId: to.id,
            });
          const done = await copyIntoLibrary({
            from,
            to,
            sourceId: ref.sourceId,
            actor: { id: IMPORT_ACTOR },
            ts: options.now().toISOString(),
          });
          if (!done.accepted || done.action === undefined)
            throw refused(done.problems, refusal("rejected", "the copy was refused"));
          options.changed(to.id);
          return {
            action: done.action,
            copiedFrom: done.copiedFrom,
            provenance: done.provenance,
            targetLibraryId: to.id,
            ...(done.targetSourceId === undefined
              ? {}
              : {
                  targetSourceId: done.targetSourceId,
                  targetQualifiedRef: qualifyRef(to.id, done.targetSourceId),
                }),
          };
        }),

      /** The index of the first usable library of the path, the one the agent searches first. */
      async indexStatus(): Promise<Methods["settings.index"]["result"]> {
        return indexOf(false);
      },

      async indexRebuild(): Promise<Methods["settings.index"]["result"]> {
        return indexOf(true);
      },

      /** The usable libraries of the path with their roots and policy: what a vocabulary method works on (ADR-0038). */
      scopes(): LibraryScope[] {
        return pathState()
          .path.filter(usable)
          .map((location) => ({
            id: location.id,
            root: location.root,
            readOnly: location.policy?.read_only === true,
          }));
      },

      /** The libraries on the project's path that can be searched, in path order. */
      searchTargets(): { id: string; root: string }[] {
        return pathState()
          .path.filter(usable)
          .map((location) => ({ id: location.id, root: location.root }));
      },

      /** The libraries on the project's path that can be written to, in path order. */
      writableTargets(): { id: string; root: string }[] {
        return pathState()
          .path.filter((location) => usable(location) && location.policy?.read_only !== true)
          .map((location) => ({ id: location.id, root: location.root as string }));
      },

      /** The library a folder import targets, and whether it may be written. */
      importTarget(libraryId: string): { root: string; readOnly: boolean } {
        const location = find(libraryId);
        if (!usable(location)) throw refusal("rejected", "the library is not available");
        return { root: location.root, readOnly: location.policy?.read_only === true };
      },
    },
  };
}
export type LibraryShelves = ReturnType<typeof createLibraryShelves>;
