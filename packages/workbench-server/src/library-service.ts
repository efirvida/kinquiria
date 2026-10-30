/**
 * The Library view's read and write methods. Everything here calls `packages/library` and
 * `packages/harness`; the only logic of its own is presentation (rows, details, what differs).
 * The project directory is the harness workspace, so a library root outside it is not usable.
 */
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { basename, delimiter, dirname, extname, join, resolve } from "node:path";
import {
  type AcrossHit,
  catalogAcrossLibraries,
  createLibraryTool,
  importFolder,
  LIBRARY_ROOTS_ENV,
  libraryIndexStatus,
  readProjectLibraries,
  rebuildLibraryIndex,
  renameLibraryTool,
  resolveProjectLibraryPath,
  retrieveFromLibraryIndexed,
  searchAcrossLibraries,
  workspacePath,
  writeProjectLibraryPath,
} from "@kinquiria/harness";
import {
  ASSET_MEDIA_TYPE,
  admitImport,
  dashboard,
  dashboardNetwork,
  dashboardWorks,
  guardedSourceStore,
  ingest,
  inspectLibrary,
  isProviderPage,
  LibraryCatalog,
  type LibraryLocation,
  loadCatalogState,
  loadLibraryState,
  MemorySourceStore,
  originalAsset,
  parseQualifiedRef,
  qualifyRef,
  readLibraryManifest,
  readLibraryRegistry,
  registerLibrary,
  type SourceFilter,
  type SourceRecord,
  type SourceView,
  selectDashboard,
  sourceView,
  sourceViews,
  unregisterLibrary,
} from "@kinquiria/library";
import { createBibliometricsService } from "./bibliometrics.js";
import type { EmbeddingSupport } from "./embedding-tasks.js";
import { domain, domainAsync, InvalidParams, MethodError } from "./errors.js";
import type { Methods } from "./methods.js";

export const DEFAULT_LIBRARY_ID = "default";
/** An import file larger than this is refused before it is read. */
const MAX_IMPORT_BYTES = 16 * 1024 * 1024;
/** Entries admitted per import record, the batch size of the harness's `importRun`. */
const IMPORT_BATCH = 25;
const IMPORT_ACTOR = "app:workbench";
const FORMAT_OF_EXTENSION: Readonly<
  Record<string, Methods["library.importFile"]["params"]["format"]>
> = {
  ".bib": "bibtex",
  ".ris": "ris",
  ".json": "csl-json",
};
const DEFAULT_LIBRARY_NAME = "Library";
const MAX_PAGE = 500;

const FILE_KIND: Readonly<Record<string, "PDF" | "XML" | "HTML">> = {
  [ASSET_MEDIA_TYPE.pdf]: "PDF",
  [ASSET_MEDIA_TYPE.jats]: "XML",
  [ASSET_MEDIA_TYPE.elsevierXml]: "XML",
  [ASSET_MEDIA_TYPE.tei]: "XML",
  [ASSET_MEDIA_TYPE.html]: "HTML",
};

/** The files a person attached or the library acquired for a source, newest first, once each. */
function filesOf(catalog: LibraryCatalog, sourceId: string) {
  const versionIds = new Set(catalog.versionsOf(sourceId).map((v) => v.id));
  const seen = new Set<string>();
  const files: { kind: "PDF" | "XML" | "HTML"; byteHash: string; bytes: number }[] = [];
  for (const asset of [...catalog.state.assets].reverse()) {
    const kind = FILE_KIND[asset.mediaType];
    if (
      !versionIds.has(asset.sourceVersionId) ||
      asset.derivedFrom !== undefined ||
      kind === undefined
    )
      continue;
    if (seen.has(asset.byteHash)) continue;
    seen.add(asset.byteHash);
    files.push({ kind, byteHash: asset.byteHash, bytes: asset.bytes ?? 0 });
  }
  return files;
}

type Searchable = Methods["library.sources"]["result"]["rows"][number]["searchable"];
type Row = Methods["library.sources"]["result"]["rows"][number];
type Detail = Methods["library.source"]["result"];

export interface LibraryServiceOptions {
  readonly projectDir: string;
  readonly registry: string;
  readonly defaultLibraryRoot: string;
  /** Where a library made here lives: one folder for every project, so a library can be reused. */
  readonly libraryHome: string;
  readonly now: () => Date;
  readonly changed: (libraryId: string) => void;
  /** The embedding model and runtime, for the search index's vectors. Absent: no model, no runtime. */
  readonly embedding?: EmbeddingSupport;
}

interface Opened {
  readonly location: LibraryLocation;
  readonly catalog: LibraryCatalog;
}

const usable = (location: LibraryLocation): location is LibraryLocation & { root: string } =>
  location.root !== undefined && (location.status === "ok" || location.status === "unnamed");

const normal = (value: string | number | undefined) =>
  String(value ?? "")
    .trim()
    .toLowerCase();

/** A library id from its name: lower case letters, digits and hyphens, never empty. */
const slugOf = (name: string): string =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "library";

export function createLibraryService(options: LibraryServiceOptions) {
  const workspace = options.projectDir;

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
      catalogAcrossLibraries({
        workspace,
        libraries: [{ id: location.id, root: location.root, status: "missing" }],
      });
      return location;
    } catch {
      return {
        id: location.id,
        ...(location.name === undefined ? {} : { name: location.name }),
        status: "missing",
        problems: ["the library root is not inside the project"],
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

  /**
   * One PDF, read for its identity and admitted like a folder's: offline, so the local reader is used
   * and no provider is asked. The answer has the shape of a reference file's report.
   */
  async function importPdf(
    params: Methods["library.importFile"]["params"],
    root: string,
  ): Promise<Methods["library.importFile"]["result"]> {
    return domainAsync(async () => {
      const file = workspacePath(options.projectDir, params.path);
      const stat = lstatSync(file);
      if (!stat.isFile()) throw new MethodError("rejected", "not a file");
      const folder = dirname(file);
      const report = await importFolder(
        {
          workspace: options.projectDir,
          libraryRoot: root,
          folder,
          only: basename(file),
          requestBudget: 0,
        },
        {
          now: options.now,
          // No network grant: GROBID is declared unavailable and every request is refused.
          post: async () => ({ status: 503, body: "" }),
          http: {
            get: async () => {
              throw new Error("network not granted");
            },
          },
        },
      );
      const outcome = report.files[0];
      const admitted: string[] = [];
      const matched: string[] = [];
      const problems: string[] = [];
      if (outcome === undefined) problems.push("the file could not be read");
      else if (outcome.status === "skipped_known")
        matched.push(...(outcome.sourceId === undefined ? [] : [outcome.sourceId]));
      else if (outcome.sourceId !== undefined) admitted.push(outcome.sourceId);
      if (
        outcome !== undefined &&
        outcome.sourceId === undefined &&
        outcome.status !== "skipped_known"
      )
        problems.push(`${basename(file)}: ${outcome.reason}`);
      if (outcome?.status === "skipped_known" && outcome.sourceId === undefined)
        problems.push(`${basename(file)}: ${outcome.reason}`);
      if (admitted.length > 0) options.changed(params.libraryId);
      return {
        importIds: [],
        format: "pdf" as const,
        entries: 1,
        admitted,
        matched,
        degraded: [],
        conflicts: [],
        problems,
      };
    });
  }

  function find(libraryId: string): LibraryLocation {
    const found =
      pathState().path.find((x) => x.id === libraryId) ??
      registered().find((x) => x.id === libraryId);
    if (found === undefined) throw new MethodError("not_found", `unknown library: ${libraryId}`);
    return found;
  }

  const open = (location: LibraryLocation): Opened | undefined =>
    usable(location) ? { location, catalog: LibraryCatalog.open(location.root) } : undefined;

  const openPath = (): Opened[] =>
    pathState().path.flatMap((location) => {
      const opened = open(location);
      return opened === undefined ? [] : [opened];
    });

  /** Everything the Library view shows about one source, derived from the catalogue. */
  /** The detail of one source. Shared fields come from the library's source view (ADR-0027). */
  function describe({ location, catalog }: Opened, source: SourceRecord) {
    const view = sourceView(catalog, location.id, source);
    return {
      location,
      source,
      provenance: catalog.provenance(source.id),
      authors: view.authors,
      venue: view.venue,
      year: view.year,
      abstract: catalog.versionsOf(source.id).find((v) => v.abstract !== undefined)?.abstract,
      searchable: view.searchable as Searchable,
      hasPdf: view.hasPdf,
      importedFrom: view.importedFrom,
      original: originalAsset(catalog, source.id),
      importedAt: view.importedAt,
      keywords: view.keywords,
    };
  }

  type Described = ReturnType<typeof describe>;
  const name = (d: Described) => d.location.name ?? d.location.id;
  const brief = (d: Described) => ({
    qualifiedRef: qualifyRef(d.location.id, d.source.id),
    libraryId: d.location.id,
    libraryName: name(d),
    sourceId: d.source.id,
    title: d.source.title,
    ...(d.authors[0] === undefined ? {} : { firstAuthor: d.authors[0] }),
    ...(d.year === undefined ? {} : { year: d.year }),
    ...(d.venue === undefined ? {} : { venue: d.venue }),
  });

  /** The table's free-text filter, in the library's query language: any of these fields contains it. */
  const filterQuery = (filter: string | undefined): SourceFilter | undefined => {
    const text = filter?.trim() ?? "";
    if (text === "") return undefined;
    return {
      $or: [
        { sourceId: { $contains: text } },
        { title: { $contains: text } },
        { venue: { $contains: text } },
        { authors: { $contains: text } },
        ...(/^\d{4}$/.test(text) ? [{ year: Number(text) }] : []),
      ],
    };
  };

  const toRow = (view: SourceView, libraryName: string, includeKeywords = false): Row => ({
    qualifiedRef: view.qualifiedRef,
    libraryId: view.libraryId,
    libraryName,
    sourceId: view.sourceId,
    title: view.title,
    ...(view.firstAuthor === undefined ? {} : { firstAuthor: view.firstAuthor }),
    ...(view.year === undefined ? {} : { year: view.year }),
    ...(view.venue === undefined ? {} : { venue: view.venue }),
    pdf: view.hasPdf ? "attached" : "none",
    searchable: view.searchable,
    ...(view.importedFrom === undefined ? {} : { importedFrom: view.importedFrom }),
    ...(includeKeywords ? { keywords: view.keywords } : {}),
  });

  function target(libraryId: string): { location: LibraryLocation & { root: string } } {
    const location = find(libraryId);
    if (!usable(location)) throw new MethodError("rejected", "the library is not available");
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

  function differs(records: readonly Described[]): string[] {
    const fields: [string, (d: Described) => string][] = [
      ["title", (d) => normal(d.source.title)],
      ["authors", (d) => d.authors.map(normal).join("|")],
      ["year", (d) => normal(d.year)],
      ["venue", (d) => normal(d.venue)],
    ];
    return fields
      .filter(([, value]) => new Set(records.map(value)).size > 1)
      .map(([field]) => field);
  }

  const analytics = createBibliometricsService(
    (libraryId) => {
      const opened = open(find(libraryId));
      if (opened === undefined) throw new MethodError("rejected", "the library is not available");
      return { state: opened.catalog.state, invalidRecords: opened.catalog.problems.length };
    },
    { dashboard, dashboardNetwork, dashboardWorks, selectDashboard, qualifyRef },
    () =>
      pathState().path.map((location) => ({
        libraryId: location.id,
        read: () => {
          if (!usable(location))
            throw new MethodError(
              "rejected",
              location.problems?.join("; ") || "the library is not available",
            );
          const catalog = LibraryCatalog.open(location.root);
          return { state: catalog.state, invalidRecords: catalog.problems.length };
        },
      })),
  );

  return {
    bibliometrics: analytics.bibliometrics,
    bibliometricWorks: analytics.works,
    network: analytics.network,
    projectBibliometrics: analytics.projectSummary,
    projectBibliometricWorks: analytics.projectWorks,
    projectNetwork: analytics.projectNetwork,
    libraries: (): Methods["library.libraries"]["result"] => {
      const { path, defaultUnnamed } = pathState();
      return {
        path: path.map(toLocation),
        registered: registered().map(toLocation),
        defaultUnnamed,
      };
    },

    sources(params: Methods["library.sources"]["params"]): Methods["library.sources"]["result"] {
      const offset = params.offset ?? 0;
      const limit = params.limit ?? 100;
      if (offset < 0) throw new InvalidParams("params.offset: must not be negative");
      if (limit < 1 || limit > MAX_PAGE)
        throw new InvalidParams(`params.limit: must be 1 to ${MAX_PAGE}`);
      const libraries =
        params.libraryId === undefined
          ? openPath()
          : [open(find(params.libraryId))].flatMap((x) => (x === undefined ? [] : [x]));
      // The table goes through the same query port as the agent, with a page sized for a screen.
      const names = new Map(
        libraries.map((l) => [l.location.id, l.location.name ?? l.location.id]),
      );
      const store = guardedSourceStore(
        new MemorySourceStore(libraries.flatMap((l) => sourceViews(l.catalog, l.location.id))),
        { maxLimit: MAX_PAGE },
      );
      const where = filterQuery(params.filter);
      const result = store.query({ ...(where === undefined ? {} : { where }), offset, limit });
      return {
        total: result.total,
        rows: (result.rows ?? []).map((view) =>
          toRow(
            view as SourceView,
            names.get(view.libraryId ?? "") ?? "",
            params.includeKeywords === true,
          ),
        ),
      };
    },

    source(params: Methods["library.source"]["params"]): Detail {
      let ref: ReturnType<typeof parseQualifiedRef>;
      try {
        ref = parseQualifiedRef(params.qualifiedRef);
      } catch {
        throw new InvalidParams("params.qualifiedRef: expected <library>:<source>");
      }
      const opened = open(find(ref.libraryId));
      const source = opened?.catalog.source(ref.sourceId);
      if (opened === undefined || source === undefined)
        throw new MethodError("not_found", `unknown source: ${params.qualifiedRef}`);
      const d = describe(opened, source);
      const { original } = d;
      return {
        qualifiedRef: params.qualifiedRef,
        libraryId: opened.location.id,
        libraryName: name(d),
        sourceId: source.id,
        metadata: {
          title: source.title,
          authors: d.authors,
          // A provider's own record page is not the article's address; it stays in the provenance.
          identifiers: source.externalIds
            .filter(({ scheme, value }) => scheme !== "url" || !isProviderPage(value))
            .map(({ scheme, value, origin }) => ({
              scheme,
              value,
              origin,
            })),
          keywords: d.keywords,
          ...(d.venue === undefined ? {} : { venue: d.venue }),
          ...(d.year === undefined ? {} : { year: d.year }),
          ...(d.abstract === undefined ? {} : { abstract: d.abstract }),
        },
        files: filesOf(opened.catalog, source.id),
        fullText:
          original === undefined
            ? null
            : {
                byteHash: original.byteHash,
                bytes: original.bytes ?? 0,
                ...(original.retrievedFrom === undefined
                  ? {}
                  : { retrievedFrom: original.retrievedFrom }),
                importId: original.provenance.importId,
                ...(d.importedAt === undefined ? {} : { importedAt: d.importedAt }),
              },
        searchable: d.searchable,
        provenance: d.provenance
          ? {
              sourceId: d.provenance.sourceId,
              assertions: d.provenance.assertions.map((x) => ({ ...x })),
              versions: d.provenance.versions.map((v) => ({
                id: v.id,
                versionKind: v.versionKind,
                ...(v.issued === undefined ? {} : { issued: v.issued }),
                assetIds: [...v.assetIds],
              })),
              authorships: d.provenance.authorships.map((x) => ({ ...x })),
              importIds: [...d.provenance.importIds],
              edgeIds: [...d.provenance.edgeIds],
            }
          : {
              sourceId: source.id,
              assertions: [],
              versions: [],
              authorships: [],
              importIds: [],
              edgeIds: [],
            },
      };
    },

    sameWork(): Methods["library.sameWork"]["result"] {
      const opened = openPath();
      const named = opened.filter((x) => x.location.status === "ok").map((x) => x.location);
      const view = catalogAcrossLibraries({ workspace, libraries: named });
      const groups = view.equivalent.flatMap(({ doi, members }) => {
        const records = members.flatMap((member) => {
          const library = opened.find((x) => x.location.id === member.libraryId);
          const source = library?.catalog.source(member.sourceId);
          return library === undefined || source === undefined ? [] : [describe(library, source)];
        });
        return [{ doi, records: records.map(brief), differs: differs(records) }];
      });
      return { groups };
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
          throw new MethodError("confirmation_required", "renaming a library needs confirmation");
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

    /** The index of the first usable library of the path, the one the agent searches first. */
    async indexStatus(): Promise<Methods["settings.index"]["result"]> {
      return indexOf(false);
    },

    async indexRebuild(): Promise<Methods["settings.index"]["result"]> {
      return indexOf(true);
    },

    async retrieve(
      params: Methods["library.retrieve"]["params"],
    ): Promise<Methods["library.retrieve"]["result"]> {
      if (params.limit !== undefined && (params.limit < 1 || params.limit > 100))
        throw new InvalidParams("params.limit: must be 1 to 100");
      const { path, defaultUnnamed } = pathState();
      const extra = {
        ...(params.limit === undefined ? {} : { limit: params.limit }),
        ...(params.match === undefined ? {} : { match: params.match }),
      };
      const toHit = (hit: AcrossHit) => ({
        sourceId: hit.sourceId,
        libraryId: hit.libraryId,
        qualifiedRef: hit.qualifiedRef,
        textAssetId: hit.textAssetId,
        extractor: hit.extractor,
        locator: hit.locator,
        text: hit.text,
        block: { start: hit.block.start, end: hit.block.end },
        section: hit.section,
        kind: hit.kind,
        score: hit.score,
        matchedTerms: hit.matchedTerms,
        queryTerms: hit.queryTerms,
        signals: [...hit.signals],
        ...(hit.degraded === undefined ? {} : { degraded: hit.degraded }),
      });
      return domainAsync(async () => {
        if (defaultUnnamed) {
          const only = path[0];
          if (only === undefined || !usable(only))
            return { status: "no_evidence" as const, hits: [], libraries: [] };
          const result = await retrieveFromLibraryIndexed({
            workspace,
            libraryRoot: only.root,
            query: params.query,
            ...extra,
          });
          return {
            status: result.status,
            hits: result.hits.map((hit) =>
              toHit({
                ...hit,
                libraryId: only.id,
                qualifiedRef: qualifyRef(only.id, hit.sourceId),
              }),
            ),
            libraries: [
              {
                id: only.id,
                status: result.degraded.length ? ("degraded" as const) : ("ok" as const),
                degraded: result.degraded.map((x) => ({
                  reason: x.reason,
                  sourceIds: [...x.sourceIds],
                })),
                problems: [],
              },
            ],
          };
        }
        const result = await searchAcrossLibraries({
          workspace,
          libraries: path,
          query: params.query,
          ...extra,
        });
        return {
          status: result.status,
          hits: result.hits.map(toHit),
          libraries: result.libraries.map((x) => ({
            id: x.id,
            status: x.status,
            degraded: x.degraded.map((d) => ({ reason: d.reason, sourceIds: [...d.sourceIds] })),
            problems: [...x.problems],
          })),
        };
      });
    },

    /**
     * Admit the entries of one reference file through ingest, resolve and admit, the path
     * `importRun` takes for a saved search. Offline; additive; a possible duplicate stays pending.
     */
    async importFile(
      params: Methods["library.importFile"]["params"],
    ): Promise<Methods["library.importFile"]["result"]> {
      const location = find(params.libraryId);
      if (!usable(location)) throw new MethodError("rejected", "the library is not available");
      if (location.policy?.read_only === true)
        throw new MethodError("read_only_library", `library ${params.libraryId} is read-only`);
      const root = location.root;
      if (extname(params.path).toLowerCase() === ".pdf") return importPdf(params, root);
      return domainAsync(async () => {
        const file = workspacePath(options.projectDir, params.path);
        const format = params.format ?? FORMAT_OF_EXTENSION[extname(file).toLowerCase()];
        if (format === undefined)
          throw new MethodError("rejected", "unknown format; name bibtex, ris or csl-json");
        const stat = lstatSync(file);
        if (!stat.isFile()) throw new MethodError("rejected", "not a file");
        if (stat.size > MAX_IMPORT_BYTES)
          throw new MethodError("rejected", "the file is too large");
        const ingested = ingest(format, readFileSync(file, "utf8"), {
          inputName: params.path,
        });
        const admitted: string[] = [];
        const matched: string[] = [];
        const degraded: string[] = [];
        const conflicts: { pendingId: string; reason: string }[] = [];
        const problems = [...ingested.problems];
        const importIds: string[] = [];
        for (let offset = 0; offset < ingested.entries.length; offset += IMPORT_BATCH) {
          const importId = `I-${String(loadCatalogState(root).state.imports.length + 1).padStart(4, "0")}`;
          const batch = ingested.entries.slice(offset, offset + IMPORT_BATCH);
          const outcome = await admitImport({
            root,
            importId,
            format: ingested.format,
            adapterVersion: ingested.adapterVersion,
            payloadHash: ingested.payloadHash,
            inputName: params.path,
            entries: batch,
            state: loadLibraryState(root),
            actor: { id: IMPORT_ACTOR },
            ts: options.now().toISOString(),
          });
          importIds.push(importId);
          problems.push(...outcome.problems);
          for (const entry of outcome.entries) {
            const fields = batch.find((candidate) => candidate.position === entry.position)?.fields;
            if (entry.action === "pending") {
              conflicts.push({
                pendingId: entry.pendingId ?? "",
                reason: entry.reason ?? "pending",
              });
              continue;
            }
            const id = entry.sourceId ?? "";
            (entry.action === "admitted-new" ? admitted : matched).push(id);
            if (fields?.abstract === undefined) degraded.push(id);
          }
        }
        if (importIds.length > 0) options.changed(params.libraryId);
        return {
          importIds,
          format,
          entries: ingested.entries.length,
          admitted,
          matched,
          degraded,
          conflicts,
          problems,
        };
      });
    },

    /** The libraries on the project's path that can be searched, in path order. */
    searchTargets(): { id: string; root: string }[] {
      return pathState()
        .path.filter(usable)
        .map((location) => ({ id: location.id, root: location.root }));
    },

    /** The library a folder import targets, and whether it may be written. */
    /** The libraries on the project's path that can be written to, in path order. */
    writableTargets(): { id: string; root: string }[] {
      return pathState()
        .path.filter((location) => usable(location) && location.policy?.read_only !== true)
        .map((location) => ({ id: location.id, root: location.root as string }));
    },

    importTarget(libraryId: string): { root: string; readOnly: boolean } {
      const location = find(libraryId);
      if (!usable(location)) throw new MethodError("rejected", "the library is not available");
      return { root: location.root, readOnly: location.policy?.read_only === true };
    },
  };
}
export type LibraryService = ReturnType<typeof createLibraryService>;
