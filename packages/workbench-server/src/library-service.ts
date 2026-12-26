/**
 * The Library view's read and write methods. Everything here calls `packages/library` and
 * `packages/harness`; the only logic of its own is presentation (rows, details, what differs).
 * The project directory is the harness workspace, so a library root outside it is not usable.
 */

import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { basename, delimiter, dirname, extname, join, resolve } from "node:path";
import { layoutPath } from "@kinquiria/core";
import type { HttpClient } from "@kinquiria/discovery";
import {
  type AcrossHit,
  confinedLibraryRoot,
  createLibraryTool,
  importFolder,
  importPath,
  type KeywordAssertion,
  LIBRARY_ROOTS_ENV,
  libraryIndexStatus,
  listConcepts,
  listKeywordAssertions,
  readProject,
  readProjectLibraries,
  rebuildLibraryIndex,
  recordManualKeyword,
  registerPdfExtractor,
  renameLibraryTool,
  resolveProjectLibraryPath,
  retrieveFromLibraryIndexed,
  searchAcrossLibraries,
  writeProjectLibraryPath,
} from "@kinquiria/harness";
import { joinsInForce } from "@kinquiria/ledger";
import {
  ASSET_MEDIA_TYPE,
  admitImport,
  attachFullText,
  copyIntoLibrary,
  dashboard,
  dashboardNetwork,
  dashboardWorks,
  describeSource,
  discardInboxDocument,
  enrichmentOf,
  exclusionsInForce,
  guardedSourceStore,
  type InboxExclusion,
  type InboxField,
  type InboxLikeness,
  type InboxRecord,
  type IngestedEntry,
  type IngestedFields,
  inboxAssetBytes,
  inboxEffectiveFields,
  inboxRecord,
  inboxRecords,
  inboxTypedFields,
  ingest,
  inspectLibrary,
  isProviderPage,
  LibraryCatalog,
  type LibraryLocation,
  loadCatalogState,
  loadLibraryState,
  MemorySourceStore,
  nextExclusionId,
  normalizeIdentifier,
  originalAsset,
  overlayTypedIdentifications,
  parseQualifiedRef,
  plainText,
  qualifyRef,
  readLibraryManifest,
  readLibraryRegistry,
  recordExcludedDocument,
  recordExclusion,
  recordInboxApart,
  recordInboxDocuments,
  recordInboxEdit,
  recordInboxPromotion,
  recordInboxQuestions,
  recordInboxSettlement,
  recordSourceEdit,
  registerLibrary,
  resolveEntry,
  SOURCE_EDIT_FIELDS,
  type SourceEditField,
  type SourceFilter,
  type SourceRecord,
  type SourceView,
  selectDashboard,
  sourceEditHistory,
  sourceFieldsInForce,
  sourceView,
  sourceViews,
  storeAsset,
  type TypedByPerson,
  unregisterLibrary,
} from "@kinquiria/library";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import { createBibliometricsService } from "./bibliometrics.js";
import {
  assignKeys,
  type CiteCandidate,
  citationKeyStore,
  type KeyEntry,
  type KeyMap,
} from "./citation-keys.js";
import { refusingHttp } from "./discover.js";
import { lookupDoiFields, noNetworkGrant, storedFields } from "./doi-lookup.js";
import { doiMatchOf } from "./doi-matching.js";
import type { EmbeddingSupport } from "./embedding-tasks.js";
import { domain, domainAsync, InvalidParams, MethodError, refusal } from "./errors.js";
import { pdfToReview } from "./folder-import.js";
import { keywordsToAdd, planChanges, typedOfReference } from "./library-edit.js";
import {
  dependantsOf,
  describeDependants,
  hasLedgerDependants,
  recordedAssetHashes,
  removeSourceBytes,
  sourcePdf,
} from "./library-exclude.js";
import { attachExistingKeyword, withLibraryManualKeywords } from "./library-keywords.js";
import {
  narrow,
  ordered,
  retractionMark,
  retractionOf,
  rowFacts,
  themeRefs,
} from "./library-rows.js";
import type { LibraryScope } from "./library-scope.js";
import type { Methods } from "./methods.js";
import { personActorId } from "./person.js";
import { findReference, readSought, sameTitle } from "./reference-find.js";
import { agreement, askWhichWork } from "./title-search.js";

export const DEFAULT_LIBRARY_ID = "default";
/** An import file larger than this is refused before it is read. */
const MAX_IMPORT_BYTES = 16 * 1024 * 1024;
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
  const seen = new Set<string>();
  const files: { kind: "PDF" | "XML" | "HTML"; byteHash: string; bytes: number }[] = [];
  for (const asset of [...catalog.assetsOf(sourceId)].reverse()) {
    const kind = FILE_KIND[asset.mediaType];
    if (asset.derivedFrom !== undefined || kind === undefined) continue;
    if (seen.has(asset.byteHash)) continue;
    seen.add(asset.byteHash);
    files.push({ kind, byteHash: asset.byteHash, bytes: asset.bytes ?? 0 });
  }
  return files;
}

type Row = Methods["library.sources"]["result"]["rows"][number];
type Detail = Methods["library.source"]["result"];

const ATTACHMENT_KIND = { PDF: "pdf", XML: "xml", HTML: "html" } as const;

/** The attached files of a source as the table lists them: one per distinct file, none when none. */
const attachmentsOf = (catalog: LibraryCatalog, sourceId: string): Row["attachments"] =>
  filesOf(catalog, sourceId).map((file) => ({ kind: ATTACHMENT_KIND[file.kind] }));

/** The latest citation count any provider stated, with who said it and when. */
function citedByOf(catalog: LibraryCatalog, sourceId: string) {
  const stated = describeSource(catalog.state.descriptors, sourceId).citations.byProvider;
  return [...stated].sort((a, b) => a.asOf.localeCompare(b.asOf)).at(-1);
}

/** The authors of the version that lists them, in order, with the ORCID and affiliations records state. */
function authorDetailsOf(
  catalog: LibraryCatalog,
  sourceId: string,
): NonNullable<Detail["metadata"]["authorDetails"]> {
  const authorships = catalog.provenance(sourceId)?.authorships ?? [];
  const versionId = catalog
    .versionsOf(sourceId)
    .find((v) => authorships.some((a) => a.versionId === v.id))?.id;
  return authorships
    .filter((a) => a.versionId === versionId)
    .sort((a, b) => a.position - b.position)
    .map((a) => {
      const orcid = catalog.state.authors
        .find((x) => x.id === a.authorId)
        ?.orcids.find((id) => id.value !== "")?.value;
      const record = catalog.state.authorships.find(
        (x) => x.sourceVersionId === a.versionId && x.authorId === a.authorId,
      );
      const affiliations = [
        ...new Set((record?.affiliations ?? []).map((x) => x.text.trim()).filter((x) => x !== "")),
      ];
      return {
        name: a.displayName,
        ...(orcid === undefined ? {} : { orcid }),
        ...(affiliations.length === 0 ? {} : { affiliations }),
      };
    });
}

type Searchable = Methods["library.sources"]["result"]["rows"][number]["searchable"];

/**
 * A promoted PDF's bytes go into the library's own blob store and become the source's PDF and full text,
 * exactly as a direct PDF import attached them. Returns the problem when the file could not be attached.
 */
async function attachPromotedPdf(input: {
  readonly root: string;
  readonly sourceId: string;
  readonly bytes: Uint8Array;
  readonly retrievedFrom: string;
  readonly ts: string;
}): Promise<string | undefined> {
  const stored = storeAsset(input.root, input.bytes);
  // The text is read with the PDF reader, which is registered only while a file needs it.
  const restore = registerPdfExtractor();
  try {
    const attached = await attachFullText({
      root: input.root,
      sourceId: input.sourceId,
      versionKind: "other",
      acquired: {
        byteHash: stored.byteHash,
        bytes: stored.bytes,
        mediaType: ASSET_MEDIA_TYPE.pdf,
        retrievedFrom: input.retrievedFrom,
        retrievedAt: input.ts,
      },
      actor: { id: IMPORT_ACTOR },
      ts: input.ts,
    });
    return attached.accepted ? undefined : attached.problems.join("; ");
  } finally {
    restore();
  }
}

type InboxRow = Methods["imports.list"]["result"]["documents"][number];
/** One document as the documents-to-review list shows it: what it says now, and where it came from. */
/** What the resolver found in common, as the person is told it: the strongest of the signals. */
function likenessOf(evidence: readonly string[]): InboxLikeness {
  if (evidence.some((item) => item.startsWith("doi:"))) return "doi";
  if (evidence.some((item) => item.startsWith("isbn:"))) return "isbn";
  return evidence.includes("title-key-equal") ? "title" : "authors";
}

function inboxRow(record: InboxRecord): InboxRow {
  const { document, settled, candidates } = record;
  const now = inboxEffectiveFields(record) as Record<string, unknown>;
  const fields = storedFields(now) as InboxRow["fields"];
  return {
    id: document.id,
    state: record.promotion === undefined ? "waiting" : "promoted",
    format: document.format,
    source: document.source,
    ...(document.entryKey === undefined ? {} : { entryKey: document.entryKey }),
    libraryId: document.libraryId,
    importedAt: document.importedAt,
    ...(settled?.work === undefined
      ? {
          outcome: document.outcome,
          ...(document.identifiedBy === undefined ? {} : { identifiedBy: document.identifiedBy }),
        }
      : {
          outcome: "identified" as const,
          identifiedBy: { scheme: "doi", value: settled.work.doi },
        }),
    ...(settled === undefined
      ? {}
      : { settled: { answer: settled.answer, by: settled.by, ts: settled.ts } }),
    ...(candidates.length === 0 || record.promotion !== undefined
      ? {}
      : {
          candidates: candidates.map((work) => {
            const { author: sameAuthor, year: sameYear } = agreement(document.read, work);
            return {
              title: work.title,
              doi: work.doi,
              ...(work.authors === undefined ? {} : { authors: [...work.authors] }),
              ...(work.year === undefined ? {} : { year: work.year }),
              ...(work.container === undefined ? {} : { container: work.container }),
              ...(sameAuthor === undefined ? {} : { sameAuthor }),
              ...(sameYear === undefined ? {} : { sameYear }),
            };
          }),
        }),
    fields: fields as InboxRow["fields"],
    typed: inboxTypedFields(record),
    ...(record.apart.length === 0 ? {} : { apart: [...record.apart] }),
    problems: [...document.problems],
    ...(document.excludedFrom === undefined
      ? {}
      : {
          excludedFrom: {
            libraryId: document.excludedFrom.libraryId,
            sourceId: document.excludedFrom.sourceId,
            qualifiedRef: qualifyRef(
              document.excludedFrom.libraryId,
              document.excludedFrom.sourceId,
            ),
            exclusionId: document.excludedFrom.exclusionId,
            by: document.excludedFrom.by,
            ts: document.excludedFrom.ts,
            ...(document.excludedFrom.reason === undefined
              ? {}
              : { reason: document.excludedFrom.reason }),
          },
        }),
    ...(record.promotion === undefined
      ? {}
      : {
          promotedTo: {
            libraryId: record.promotion.libraryId,
            sourceId: record.promotion.sourceId,
            importId: record.promotion.importId,
            by: record.promotion.by,
            ts: record.promotion.ts,
          },
        }),
  };
}

const isHttpUrl = (text: string): boolean => {
  try {
    return ["http:", "https:"].includes(new URL(text).protocol);
  } catch {
    return false;
  }
};

/** The identifiers that name one work and so refuse a second record of it (T62). */
const IDENTIFIER_SCHEMES = ["doi", "isbn"] as const;
/** The origin and the adapter recorded for a reference a person added without a file. */
const ADDED_BY_HAND = "added by hand";
/** What another part refused, in its words; when it gave none, the sentence of this place. */
const refused = (problems: readonly string[] | undefined, otherwise: MethodError): MethodError => {
  const said = problems?.join("; ") ?? "";
  return said === "" ? otherwise : new MethodError("rejected", said);
};
const unknownLibrary = (libraryId: string): never => {
  throw refusal("not_found", "unknown library: {libraryId}", { libraryId });
};
type IdentifierScheme = (typeof IDENTIFIER_SCHEMES)[number];
/** Who has an identifier already: a reference of a library, or a document that waits (`waiting`) in Documents to review. */
interface IdentifierHolder {
  readonly label: string;
  readonly ref: string;
  readonly waiting: boolean;
}
/** One work, one record: the refusal that names who holds the identifier. */
const alreadyBelongs = (
  scheme: IdentifierScheme,
  value: string,
  holder: IdentifierHolder,
): MethodError => {
  const identifier = { scheme: scheme.toUpperCase(), value, ref: holder.ref };
  return holder.waiting
    ? refusal(
        "duplicate",
        "{scheme} {value} already belongs to Documents to review as {ref}",
        identifier,
      )
    : refusal("duplicate", "{scheme} {value} already belongs to {library} as {ref}", {
        ...identifier,
        library: holder.label,
      });
};

/** An identifier as the library compares it: normalized when it is valid, else as typed. */
const identifierKey = (scheme: IdentifierScheme, raw: string): string =>
  normalizeIdentifier(scheme, raw)?.value ?? raw.trim();

/**
 * The values a person typed, checked and normalized. An empty value clears the field (`null`), except
 * the title, which a document cannot lose. A refusal is an invalid parameter: nothing is written.
 */
export function validateInboxEdits(
  fields: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const edits: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    const text = typeof value === "string" ? value.trim() : "";
    switch (name as InboxField) {
      case "title":
        if (text === "") throw new InvalidParams("title must not be empty");
        edits.title = text;
        break;
      case "authors":
      case "keywords": {
        const items = (value as readonly string[])
          .map((item) => item.trim())
          .filter((item) => item !== "");
        edits[name] = items.length > 0 ? items : null;
        break;
      }
      case "year":
        if (text !== "" && !/^\d{4}$/.test(text))
          throw new InvalidParams("year must be four digits");
        edits.year = text === "" ? null : text;
        break;
      case "doi":
      case "isbn":
      case "issn": {
        if (text === "") {
          edits[name] = null;
          break;
        }
        const normal = normalizeIdentifier(name as "doi" | "isbn" | "issn", text);
        if (normal === undefined)
          throw new InvalidParams(`${name} is not a valid ${name.toUpperCase()}`);
        edits[name] = normal.value;
        break;
      }
      case "url":
        if (text !== "" && !isHttpUrl(text))
          throw new InvalidParams("url must be an http or https address");
        edits.url = text === "" ? null : text;
        break;
      default:
        edits[name] = text === "" ? null : text;
    }
  }
  return edits;
}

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
  /** The client a metadata-provider lookup goes through. Absent: no request leaves the process. */
  readonly http?: HttpClient;
}

interface Opened {
  readonly location: LibraryLocation & { readonly root: string };
  readonly catalog: LibraryCatalog;
}

const usable = (location: LibraryLocation): location is LibraryLocation & { root: string } =>
  location.root !== undefined && (location.status === "ok" || location.status === "unnamed");

/** A library id from its name: lower case letters, digits and hyphens, never empty. */
const slugOf = (name: string): string =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "library";

/** The keywords a person added, by qualified ref: the library's `manual` assertions (ADR-0011, ADR-0038). */
function manualKeywordsOf(root: string): ReadonlyMap<string, readonly KeywordAssertion[]> {
  const found = new Map<string, KeywordAssertion[]>();
  for (const assertion of listKeywordAssertions(root)) {
    if (assertion.origin !== "manual") continue;
    for (const ref of assertion.refs) found.set(ref, [...(found.get(ref) ?? []), assertion]);
  }
  return found;
}

/** The newest of several keyword assertions, as the mark of a person's edit needs it. */
const latestOf = (
  assertions: readonly KeywordAssertion[],
): { readonly by: string; readonly ts: string; readonly id: string } => {
  const newest = [...assertions].sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0))[0];
  return newest === undefined
    ? { by: "", ts: "", id: "" }
    : { by: newest.by, ts: newest.ts, id: newest.id };
};

/** A source's declared keywords, then the ones a person added, each normal form once. */
function withManualKeywords(
  declared: readonly string[],
  manual: readonly KeywordAssertion[],
): string[] {
  const seen = new Set(declared.map(normalizeKeyword));
  const labels = [...declared];
  for (const assertion of manual)
    if (!seen.has(assertion.form)) {
      seen.add(assertion.form);
      labels.push(assertion.label);
    }
  return labels;
}

/** Libraries of before keep the marks of the publisher in their abstracts: they are taken out when it is shown. */
function abstractOf(catalog: LibraryCatalog, sourceId: string): string | undefined {
  const marked = catalog.versionsOf(sourceId).find((v) => v.abstract !== undefined)?.abstract;
  return marked === undefined ? undefined : plainText(marked);
}

export function createLibraryService(options: LibraryServiceOptions) {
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

  /**
   * One PDF, read for its identity and kept in the documents to review (S14): offline, so the local reader
   * is used and no provider is asked. Nothing is admitted into a library; a person promotes the document.
   */
  /** New documents are waiting for review: the window that lists them is told, as it is for every other change. */
  function announceDocuments(libraryId: string, added: number): void {
    if (added > 0) options.changed(libraryId);
  }

  async function importPdf(
    params: Methods["library.importFile"]["params"],
    root: string,
  ): Promise<Methods["library.importFile"]["result"]> {
    return domainAsync(async () => {
      // S13: the app chose this file, so it may sit outside the project.
      const file = importPath(options.projectDir, params.path, true);
      const stat = lstatSync(file);
      if (!stat.isFile()) throw refusal("rejected", "not a file");
      const folder = dirname(file);
      const review = pdfToReview({
        workspace,
        libraryId: params.libraryId,
        source: () => params.path,
        now: options.now,
      });
      const report = await importFolder(
        {
          workspace: options.projectDir,
          libraryRoot: root,
          folder,
          only: basename(file),
          requestBudget: 0,
          personChosen: true,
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
          intake: review.intake,
        },
      );
      const outcome = report.files[0];
      const matched: string[] = [];
      const problems: string[] = [];
      if (outcome === undefined) problems.push("the file could not be read");
      else if (outcome.status === "skipped_known") {
        if (outcome.sourceId !== undefined) matched.push(outcome.sourceId);
        else problems.push(`${basename(file)}: ${outcome.reason}`);
      } else if (outcome.status === "failed") problems.push(`${basename(file)}: ${outcome.reason}`);
      const documents = review.review.documents;
      return {
        importIds: [],
        format: "pdf" as const,
        entries: 1,
        admitted: [],
        matched,
        degraded: [],
        conflicts: [],
        problems,
        documentIds: documents.map((document) => document.id),
        documents: documents.length,
        identified: documents.filter((document) => document.outcome === "identified").length,
        nothingRead: documents.filter((document) => document.outcome === "nothing").length,
        alreadyInInbox: review.review.existing,
      };
    });
  }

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

  /** Every DOI and ISBN of the project's libraries, with the references that have it, in the order of the libraries. */
  function identifiersHeld(): Map<string, string[]> {
    const held = new Map<string, string[]>();
    for (const location of pathState().path) {
      if (!usable(location)) continue;
      for (const { source } of loadLibraryState(location.root).sources)
        for (const { scheme, value } of source.externalIds) {
          if (!(IDENTIFIER_SCHEMES as readonly string[]).includes(scheme)) continue;
          const key = `${scheme} ${identifierKey(scheme as IdentifierScheme, value)}`;
          const refs = held.get(key);
          if (refs === undefined) held.set(key, [qualifyRef(location.id, source.id)]);
          else refs.push(qualifyRef(location.id, source.id));
        }
    }
    return held;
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

  /**
   * Take a reference out of the reading view (ADR-0058). The waiting document is written first, so a failure
   * between the two writes leaves a document and a reference in the library, never a reference nobody lists.
   */
  async function excludeSource(qualifiedRef: string, reason: string | undefined) {
    const { opened, source } = editable(qualifiedRef);
    const { location, catalog } = opened;
    refuseReadOnly(location, "leave it");
    const dependants = await dependantsOf(workspace, location.root, source.id, location.id);
    const keywords = sourceView(catalog, location.id, source).keywords;
    const fields = {
      ...sourceFieldsInForce(catalog.state, source.id),
      ...(keywords.length === 0 ? {} : { keywords: [...keywords] }),
    } as unknown as IngestedFields;
    const pdf = sourcePdf(location.root, catalog.state, source.id);
    const ts = options.now().toISOString();
    const exclusionId = nextExclusionId(location.root);
    const why = reason?.trim();
    const document = recordExcludedDocument(workspace, {
      format: pdf === undefined ? "csl-json" : "pdf",
      source: qualifiedRef,
      libraryId: location.id,
      fields,
      ...(pdf === undefined ? {} : { bytes: pdf }),
      excludedFrom: {
        libraryId: location.id,
        sourceId: source.id,
        exclusionId,
        by: person,
        ts,
        ...(why === undefined || why === "" ? {} : { reason: why }),
      },
    });
    const written = await recordExclusion(location.root, {
      id: exclusionId,
      sourceId: source.id,
      op: "exclude",
      actor: { id: person },
      ts,
      ...(why === undefined || why === "" ? {} : { reason: why }),
      inboxId: document.id,
    });
    if (!written.accepted) {
      discardInboxDocument(workspace, document.id, person, ts);
      throw refused(written.problems, refusal("rejected", "the exclusion was refused"));
    }
    options.changed(location.id);
    return { document, exclusionId, dependants, location, sourceId: source.id };
  }

  /** The end of an excluded reference: recorded in its library, its own copies of the files removed. */
  async function deleteFromLibrary(
    location: LibraryLocation & { readonly root: string },
    sourceId: string,
    inboxId: string,
  ) {
    // The files of the references joined with it go with it.
    const hashes = LibraryCatalog.open(location.root)
      .idsOf(sourceId)
      .flatMap((id) => recordedAssetHashes(location.root, id));
    const written = await recordExclusion(location.root, {
      sourceId,
      op: "delete",
      actor: { id: person },
      ts: options.now().toISOString(),
      inboxId,
    });
    if (!written.accepted)
      throw refused(written.problems, refusal("rejected", "the deletion was refused"));
    removeSourceBytes(location.root, hashes);
    options.changed(location.id);
  }

  const cannotDelete = (
    qualifiedRef: string,
    dependants: Awaited<ReturnType<typeof dependantsOf>>,
  ) =>
    refusal(
      "has_dependants",
      "{qualifiedRef} cannot be deleted: {dependants} rest on it. Retract the source in the ledger and settle those first, or exclude it instead",
      { qualifiedRef, dependants: describeDependants(dependants) },
    );

  /** Bring an excluded reference back as itself (same id, its edits and PDF). Undefined when it is no longer excluded. */
  async function restoreExcluded(
    record: InboxRecord,
    location: LibraryLocation,
    docId: string,
  ): Promise<Methods["imports.promote"]["result"] | undefined> {
    const from = record.document.excludedFrom as InboxExclusion;
    const root = location.root as string;
    if (
      exclusionsInForce(loadCatalogState(root).state.exclusions).get(from.sourceId)?.op !==
      "exclude"
    )
      return undefined;
    const now = inboxEffectiveFields(record) as Record<string, unknown>;
    // One work, one record: an identifier another record took while this one waited is refused, as imports.update does.
    for (const scheme of IDENTIFIER_SCHEMES) {
      const value = now[scheme];
      if (typeof value !== "string" || value.trim() === "") continue;
      const key = identifierKey(scheme, value);
      const inLibrary = loadLibraryState(root).sources.find(({ source }) =>
        source.externalIds.some(
          (x) => x.scheme === scheme && identifierKey(scheme, x.value) === key,
        ),
      );
      const waiting = inboxRecords(workspace).find((other) => {
        if (other.document.id === docId || other.promotion !== undefined) return false;
        const held = inboxEffectiveFields(other)[scheme];
        return typeof held === "string" && identifierKey(scheme, held) === key;
      });
      const holder: IdentifierHolder | undefined =
        inLibrary !== undefined
          ? {
              label: location.name ?? location.id,
              ref: qualifyRef(location.id, inLibrary.source.id),
              waiting: false,
            }
          : waiting === undefined
            ? undefined
            : { label: "Documents to review", ref: waiting.document.id, waiting: true };
      if (holder !== undefined) throw alreadyBelongs(scheme, value, holder);
    }
    const written = await recordExclusion(root, {
      sourceId: from.sourceId,
      op: "restore",
      actor: { id: person },
      ts: options.now().toISOString(),
      inboxId: docId,
    });
    if (!written.accepted)
      throw refused(written.problems, refusal("rejected", "the restore was refused"));
    const catalog = LibraryCatalog.open(root);
    const source = catalog.source(from.sourceId);
    if (source === undefined)
      throw refusal("rejected", "{sourceId} did not come back", { sourceId: from.sourceId });
    // What the person typed while the document waited is an edit of the reference that comes back.
    const typed: Record<string, unknown> = {};
    for (const name of Object.keys(record.edits))
      if ((SOURCE_EDIT_FIELDS as readonly string[]).includes(name)) typed[name] = now[name] ?? null;
    const changes = planChanges(
      sourceFieldsInForce(catalog.state, source.id),
      typed,
      SOURCE_EDIT_FIELDS,
    );
    if (changes.length > 0) {
      const edited = await recordSourceEdit(root, {
        sourceId: source.id,
        actor: { id: person },
        ts: options.now().toISOString(),
        changes,
      });
      if (!edited.accepted)
        throw refused(edited.problems, refusal("rejected", "the edit was refused"));
    }
    recordInboxPromotion(workspace, docId, {
      libraryId: location.id,
      sourceId: source.id,
      importId: source.provenance.importId,
      by: person,
      ts: options.now().toISOString(),
    });
    options.changed(location.id);
    return {
      id: docId,
      libraryId: location.id,
      sourceId: source.id,
      importId: source.provenance.importId,
    };
  }

  const open = (location: LibraryLocation): Opened | undefined =>
    usable(location) ? { location, catalog: LibraryCatalog.open(location.root) } : undefined;

  /** Where the stored citation keys of this project live (M1 of Phase M; see citation-keys.ts for why they are stored). */
  const keyStore = citationKeyStore(layoutPath(workspace, "citationKeys"));

  /** What bears on a source's citation key: libraries in the order given, each library's sources in id order. */
  const citeCandidates = (opened: readonly Opened[]): CiteCandidate[] =>
    opened.flatMap(({ location, catalog }) => {
      const imported = catalog.importKeysBySource();
      const family = new Map(
        catalog.state.authors.flatMap((a) =>
          a.familyName === undefined ? [] : [[a.displayName, a.familyName] as const],
        ),
      );
      return [...sourceViews(catalog, location.id)]
        .sort((a, b) =>
          a.sourceId.length === b.sourceId.length
            ? a.sourceId.localeCompare(b.sourceId)
            : a.sourceId.length - b.sourceId.length,
        )
        .map((view) => ({
          ref: view.qualifiedRef,
          importKeys: imported.get(view.sourceId) ?? [],
          family: view.firstAuthor === undefined ? undefined : family.get(view.firstAuthor),
          firstAuthor: view.firstAuthor,
          year: view.year,
          title: view.title,
        }));
    });

  /**
   * The citation key of every source of these libraries: assigned now for the sources that have none, kept for the
   * rest. A project folder that cannot be written still gets keys, only not kept; a mapping file that cannot be read
   * is left alone and not used, because starting over would re-key sources.
   */
  /** The library source that holds a DOI or an ISBN, with its title. */
  function libraryHolder(scheme: IdentifierScheme, value: string) {
    const holder = identifierHolder(scheme, value, "");
    if (holder === undefined || !holder.ref.includes(":")) return undefined;
    const { libraryId, sourceId } = parseQualifiedRef(holder.ref);
    const source = open(find(libraryId))?.catalog.source(sourceId);
    return source === undefined ? undefined : { ...holder, title: source.title };
  }

  /** The keys as they were last told, good while the libraries and the file that keeps the keys are the same. */
  let told:
    | { catalogs: readonly LibraryCatalog[]; ids: string; file: string; keys: KeyMap }
    | undefined;

  function citationKeys(opened: readonly Opened[]): KeyMap {
    const ids = opened.map(({ location }) => location.id).join("\n");
    if (
      told !== undefined &&
      told.ids === ids &&
      told.file === keyStore.stamp() &&
      told.catalogs.every((catalog, at) => catalog === opened[at]?.catalog)
    )
      return told.keys;
    const keys = readCitationKeys(opened);
    // Stamped after the keys were written: another program that writes them later is seen.
    told = { catalogs: opened.map(({ catalog }) => catalog), ids, file: keyStore.stamp(), keys };
    return keys;
  }

  function readCitationKeys(opened: readonly Opened[]): KeyMap {
    let stored: KeyMap = {};
    let keep = true;
    try {
      stored = keyStore.load();
    } catch {
      keep = false;
    }
    const { map, changed } = assignKeys(stored, citeCandidates(opened));
    if (changed && keep) {
      try {
        keyStore.save(map);
      } catch {
        // Read-only project: the keys of this call are right, but nothing keeps them.
      }
    }
    return withJoined(map, opened);
  }

  /** The keys of a reference joined with another one name that one too; what is stored stays, for the day they are split. */
  function withJoined(stored: KeyMap, opened: readonly Opened[]): KeyMap {
    const keys: Record<string, KeyEntry> = { ...stored };
    for (const { location, catalog } of opened)
      for (const { from } of joinsInForce(catalog.state.identityEvents)) {
        const old = qualifyRef(location.id, from);
        const shown = qualifyRef(location.id, catalog.resolve(from));
        const [gone, held] = [keys[old], keys[shown]];
        if (gone === undefined || held === undefined) continue;
        delete keys[old];
        keys[shown] = { key: held.key, aliases: [...held.aliases, gone.key, ...gone.aliases] };
      }
    return keys;
  }

  const openPath = (): Opened[] =>
    pathState().path.flatMap((location) => {
      const opened = open(location);
      return opened === undefined ? [] : [opened];
    });

  /** Everything the Library view shows about one source, derived from the catalogue. */
  /** The detail of one source. Shared fields come from the library's source view (ADR-0027). */
  function describe({ location, catalog }: Opened, source: SourceRecord) {
    const view = sourceView(catalog, location.id, source);
    const doi = source.externalIds.find((id) => id.scheme === "doi")?.value;
    // What a person typed for an unidentified file shows over the imported title and DOI.
    const [shown] = overlayTypedIdentifications(location.root, [
      { sourceId: source.id, title: source.title, ...(doi === undefined ? {} : { doi }) },
    ]);
    // A person's edit of the accepted reference is later than the typed identification of its file and wins.
    const edited = typedOfReference(catalog.state.sourceEdits, source.id, undefined, undefined);
    const editedFields = new Set<string>(edited?.fields ?? []);
    const manual = manualKeywordsOf(location.root).get(qualifyRef(location.id, source.id)) ?? [];
    const typed = typedOfReference(
      catalog.state.sourceEdits,
      source.id,
      manual[0] === undefined ? undefined : latestOf(manual),
      shown?.typed,
    );
    return {
      location,
      source,
      title: editedFields.has("title") ? source.title : (shown?.title ?? source.title),
      doi: editedFields.has("doi") ? doi : shown?.doi,
      typed,
      provenance: catalog.provenance(source.id),
      authors: view.authors,
      venue: view.venue,
      year: view.year,
      abstract: abstractOf(catalog, source.id),
      searchable: view.searchable as Searchable,
      hasPdf: view.hasPdf,
      importedFrom: view.importedFrom,
      original: originalAsset(catalog, source.id),
      importedAt: view.importedAt,
      keywords: withManualKeywords(view.keywords, manual),
    };
  }

  type Described = ReturnType<typeof describe>;
  const name = (d: Described) => d.location.name ?? d.location.id;

  /** More words than these say nothing more, and a query has a limit of clauses. */
  const FILTER_WORDS = 8;

  /**
   * The free-text filter, in the library's query language: every word is in one of these fields, in any order, as a person
   * remembers a paper ("savage 2008", "scaling mammals").
   */
  const filterQuery = (
    filter: string | undefined,
    keyed: Readonly<Record<string, { readonly key: string }>>,
  ): SourceFilter | undefined => {
    const words = (filter ?? "").split(/\s+/).filter((word) => word !== "");
    if (words.length === 0) return undefined;
    const has = (word: string): SourceFilter => {
      // The citation key a person types in `\cite{…}` finds its source too (M1 of Phase M).
      const lower = word.toLowerCase();
      const byKey = Object.entries(keyed)
        .filter(([, held]) => held.key.toLowerCase().includes(lower))
        .map(([ref]) => ref);
      return {
        $or: [
          ...(byKey.length === 0 ? [] : [{ qualifiedRef: { $in: byKey } }]),
          { sourceId: { $contains: word } },
          { title: { $contains: word } },
          { venue: { $contains: word } },
          { authors: { $contains: word } },
          ...(/^\d{4}$/.test(word) ? [{ year: Number(word) }] : []),
        ],
      };
    };
    return { $and: words.slice(0, FILTER_WORDS).map(has) };
  };

  /** The ISSN and language the descriptors state (.bib, providers); absent when none does. */
  const descriptorFields = (
    catalog: LibraryCatalog,
    sourceId: string,
  ): { issn?: string; language?: string } => {
    const view = describeSource(catalog.state.descriptors, sourceId);
    // An ISSN a person typed, or cleared, outranks what the providers' descriptors state.
    const edited = typedOfReference(catalog.state.sourceEdits, sourceId, undefined, undefined);
    const issn = edited?.fields.includes("issn")
      ? catalog.source(sourceId)?.externalIds.find((id) => id.scheme === "issn")?.value
      : view.issn;
    return {
      ...(issn === undefined ? {} : { issn }),
      ...(view.language === undefined ? {} : { language: view.language }),
    };
  };

  const toRow = (
    view: SourceView & { readonly typed?: TypedByPerson },
    catalog: LibraryCatalog,
    libraryName: string,
    includeKeywords = false,
  ): Omit<Row, "citeKey"> => ({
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
    // Bibliometrics counts an absent workKind as unknown; the tree and the table use the same bucket.
    workKind: view.workKind ?? "unknown",
    attachments: attachmentsOf(catalog, view.sourceId),
    ...(view.citations === undefined ? {} : { citedBy: view.citations }),
    ...(view.importedFrom === undefined ? {} : { importedFrom: view.importedFrom }),
    ...(includeKeywords ? { keywords: view.keywords } : {}),
    ...(view.typed === undefined ? {} : { typed: view.typed }),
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

  const analytics = createBibliometricsService(
    (libraryId) => {
      const opened = open(find(libraryId));
      if (opened === undefined) throw refusal("rejected", "the library is not available");
      return {
        state: withLibraryManualKeywords(
          opened.catalog.state,
          opened.location.id,
          opened.location.root,
        ),
        invalidRecords: opened.catalog.problems.length,
      };
    },
    { dashboard, dashboardNetwork, dashboardWorks, selectDashboard, qualifyRef },
    () =>
      pathState().path.map((location) => ({
        libraryId: location.id,
        read: () => {
          if (!usable(location))
            throw refused(location.problems, refusal("rejected", "the library is not available"));
          const catalog = LibraryCatalog.open(location.root);
          return {
            state: withLibraryManualKeywords(catalog.state, location.id, location.root),
            invalidRecords: catalog.problems.length,
          };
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
    projectNetworkVOSviewer: analytics.projectNetworkVOSviewer,
    /**
     * What the manuscript build cites against: the citation keys of every source of the project's libraries, and
     * where each source is (its library's folder and its id there). The key only finds the source; the reference is
     * its identity (ADR-0008).
     */
    citable(): {
      readonly keys: KeyMap;
      readonly where: ReadonlyMap<
        string,
        { readonly libraryRoot: string; readonly sourceId: string }
      >;
      readonly labels: ReadonlyMap<string, string>;
    } {
      const opened = openPath();
      const keys = citationKeys(opened);
      const where = new Map<string, { libraryRoot: string; sourceId: string }>();
      const labels = new Map<string, string>();
      for (const { location, catalog } of opened) {
        const family = new Map(
          catalog.state.authors.flatMap((a) =>
            a.familyName === undefined ? [] : [[a.displayName, a.familyName] as const],
          ),
        );
        for (const view of sourceViews(catalog, location.id)) {
          // As the `\cite{` list says it: the first author's family name and "et al.".
          const author =
            view.firstAuthor === undefined
              ? undefined
              : `${family.get(view.firstAuthor) ?? view.firstAuthor} et al.`;
          labels.set(
            view.qualifiedRef,
            [author, view.year === undefined ? undefined : String(view.year)]
              .filter((part) => part !== undefined)
              .join(" · ") || view.title,
          );
          if (location.root !== undefined)
            where.set(view.qualifiedRef, { libraryRoot: location.root, sourceId: view.sourceId });
        }
      }
      return { keys, where, labels };
    },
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

    /** `claims`: how many claims rest on each reference, by qualified ref, when the caller read the ledgers. */
    sources(
      params: Methods["library.sources"]["params"],
      claims: ReadonlyMap<string, number> = new Map(),
    ): Methods["library.sources"]["result"] {
      const offset = params.offset ?? 0;
      const limit = params.limit ?? 100;
      if (offset < 0) throw new InvalidParams("params.offset: must not be negative");
      if (limit < 1 || limit > MAX_PAGE)
        throw new InvalidParams(`params.limit: must be 1 to ${MAX_PAGE}`);
      const onPath = openPath();
      const libraries =
        params.libraryId === undefined
          ? onPath
          : [open(find(params.libraryId))].flatMap((x) => (x === undefined ? [] : [x]));
      // A key is unique across the project's libraries, so it is assigned over all of them, not over the ones shown.
      const named = citationKeys([
        ...onPath,
        ...libraries.filter((l) => !onPath.some((p) => p.location.id === l.location.id)),
      ]);
      // The table goes through the same query port as the agent, with a page sized for a screen.
      const names = new Map(
        libraries.map((l) => [l.location.id, l.location.name ?? l.location.id]),
      );
      const manualByLibrary = new Map(
        libraries.map((l) => [l.location.id, manualKeywordsOf(l.location.root)]),
      );
      const facts = new Map(
        libraries.map((l) => [
          l.location.id,
          rowFacts(l.catalog, (id) => filesOf(l.catalog, id).length),
        ]),
      );
      const themed = params.theme;
      const theme =
        themed === undefined
          ? undefined
          : themeRefs(
              libraries.find((l) => l.location.id === themed.libraryId)?.location.root ??
                unknownLibrary(themed.libraryId),
              themed.themeId,
            );
      const terms =
        params.terms === undefined
          ? undefined
          : new Map(
              libraries.map(({ location }) => {
                const asked = new Set(
                  params.terms?.flatMap((t) => (t.libraryId === location.id ? [t.id] : [])),
                );
                const forms = asked.size === 0 ? [] : listConcepts(location.root);
                return [
                  location.id,
                  new Set(forms.flatMap((term) => (asked.has(term.id) ? term.forms : []))),
                ];
              }),
            );
      // The typed titles are laid over the views first, one call per library, so the free-text
      // filter finds a source by what the table shows.
      const all = libraries.flatMap((l) => {
        const views = sourceViews(l.catalog, l.location.id);
        // A person's edit of the accepted reference is later than a typed identification and wins.
        return overlayTypedIdentifications(l.location.root, views).map((shown, index) => {
          const edited = typedOfReference(
            l.catalog.state.sourceEdits,
            shown.sourceId,
            undefined,
            undefined,
          );
          const view = views[index] as SourceView;
          return {
            ...shown,
            ...(edited?.fields.includes("title") ? { title: view.title } : {}),
            ...(edited?.fields.includes("doi") && view.doi !== undefined ? { doi: view.doi } : {}),
          };
        });
      });
      const store = guardedSourceStore(
        new MemorySourceStore(
          ordered(
            narrow(all, params, {
              facts,
              claims,
              terms,
              theme,
              keywordsOf: (view) =>
                withManualKeywords(
                  view.keywords,
                  manualByLibrary.get(view.libraryId)?.get(view.qualifiedRef) ?? [],
                ),
            }),
            params.sort,
            facts,
            { claims, libraryName: (id) => names.get(id) ?? id },
          ),
        ),
        { maxLimit: MAX_PAGE },
      );
      const text = filterQuery(params.filter, named);
      // Bibliometrics counts an absent workKind as unknown; the tree uses the same bucket.
      const kind =
        params.workKind === "unknown"
          ? { workKind: { $exists: false } }
          : { workKind: params.workKind };
      const where =
        params.workKind === undefined
          ? text
          : { $and: [kind, ...(text === undefined ? [] : [text])] };
      const result = store.query({ ...(where === undefined ? {} : { where }), offset, limit });
      const catalogs = new Map(libraries.map((l) => [l.location.id, l.catalog]));
      return {
        total: result.total,
        rows: (result.rows ?? []).map((view) => {
          const catalog = catalogs.get(view.libraryId ?? "");
          if (catalog === undefined) throw refusal("not_found", "unknown library");
          const shown = view as SourceView & { readonly typed?: TypedByPerson };
          const manual = manualByLibrary.get(shown.libraryId)?.get(shown.qualifiedRef) ?? [];
          const typed = typedOfReference(
            catalog.state.sourceEdits,
            shown.sourceId,
            manual.length === 0 ? undefined : latestOf(manual),
            shown.typed,
          );
          const row = toRow(
            shown,
            catalog,
            names.get(view.libraryId ?? "") ?? "",
            params.includeKeywords === true,
          );
          const fact = facts.get(shown.libraryId);
          const added = fact?.added.get(shown.sourceId);
          const retraction = retractionMark(fact?.retractions.get(shown.sourceId));
          const resting =
            params.includeClaims === true ? claims.get(shown.qualifiedRef) : undefined;
          return {
            ...row,
            ...(added === undefined ? {} : { added }),
            ...(shown.authors.length === 0 ? {} : { authorCount: shown.authors.length }),
            ...(retraction === undefined ? {} : { retraction }),
            ...(resting === undefined ? {} : { claims: resting }),
            citeKey: named[row.qualifiedRef]?.key ?? row.sourceId,
            ...(typed === undefined ? {} : { typed }),
            ...(view.sourceId === undefined ? {} : descriptorFields(catalog, view.sourceId)),
          };
        }),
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
        throw refusal("not_found", "unknown source: {qualifiedRef}", {
          qualifiedRef: params.qualifiedRef,
        });
      const d = describe(opened, source);
      const { original } = d;
      const versions = opened.catalog.versionsOf(source.id);
      const volume = versions.find((v) => v.volume !== undefined)?.volume;
      const pages = versions.find((v) => v.pages !== undefined)?.pages;
      const publisher = versions.find((v) => v.publisher !== undefined)?.publisher;
      const entryType = versions.find((v) => v.entryType !== undefined)?.entryType;
      const entered = opened.catalog.state.imports.find(
        (record) => record.id === source.provenance.importId,
      );
      const added = entered?.admittedAt;
      const retraction = retractionOf(opened.catalog, source.id, person);
      const citedBy = citedByOf(opened.catalog, source.id);
      const joined = opened.catalog.joinsOf(source.id).at(-1);
      const doiMatch = doiMatchOf(opened.catalog, source.id, d);
      const { pageCount } = describeSource(opened.catalog.state.descriptors, source.id);
      return {
        // A reference joined with another one is that one, by its own ref.
        qualifiedRef: qualifyRef(opened.location.id, source.id),
        libraryId: opened.location.id,
        libraryName: name(d),
        sourceId: source.id,
        metadata: {
          title: d.title,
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
          enrichment: enrichmentOf(opened.catalog.state.enrichments, source.id),
          ...(d.venue === undefined ? {} : { venue: d.venue }),
          ...(d.year === undefined ? {} : { year: d.year }),
          ...(d.abstract === undefined ? {} : { abstract: d.abstract }),
          ...(d.doi === undefined ? {} : { doi: d.doi }),
          ...(d.typed === undefined ? {} : { typed: d.typed }),
          ...descriptorFields(opened.catalog, source.id),
          workKind: source.workKind ?? "unknown",
          ...(added === undefined ? {} : { added }),
          ...(entered === undefined ? {} : { importedFrom: entered.inputName }),
          ...(retraction === undefined ? {} : { retraction }),
          ...(doiMatch === undefined ? {} : { doiMatch }),
          ...(joined === undefined
            ? {}
            : {
                joined: {
                  records: opened.catalog.joinsOf(source.id).length + 1,
                  by: joined.event.actor.id,
                  at: joined.event.ts,
                },
              }),
          ...(volume === undefined ? {} : { volume }),
          ...(pages === undefined ? {} : { pages }),
          ...(publisher === undefined ? {} : { publisher }),
          ...(entryType === undefined ? {} : { entryType }),
          ...(citedBy === undefined
            ? {}
            : {
                citedBy: { count: citedBy.count, provider: citedBy.provider, asOf: citedBy.asOf },
              }),
          authorDetails: authorDetailsOf(opened.catalog, source.id),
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
                // The page count a provider's record states for the work; absent when none does.
                ...(pageCount === undefined ? {} : { pages: pageCount }),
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

    /**
     * A person's edit of a reference already in a library (ADR-0057). Validated like the inbox editor's
     * edit, then recorded as a new assertion by the person; nothing a provider or the file said is touched.
     */
    sourceEdit(
      params: Methods["library.source.edit"]["params"],
    ): Promise<Methods["library.source.edit"]["result"]> {
      return domainAsync(async () => {
        const { opened, source, ref } = editable(params.qualifiedRef);
        const { location } = opened;
        if (location.policy?.read_only === true)
          throw refusal(
            "read_only_library",
            "library {libraryId} is read-only: its references cannot be edited. Copy the reference into a library you can write to, and edit the copy",
            { libraryId: location.id },
          );
        const clear = [...new Set(params.clear ?? [])];
        const { keywords: typedKeywords, ...typedFields } = params.fields;
        for (const [name, value] of Object.entries(typedFields)) {
          if (value === undefined) continue;
          const empty =
            typeof value === "string"
              ? value.trim() === ""
              : (value as readonly string[]).length === 0;
          if (empty)
            throw new InvalidParams(
              `${name} is empty; to remove it, clear it explicitly (clear: ["${name}"])`,
            );
          if (clear.includes(name as SourceEditField))
            throw new InvalidParams(`${name} cannot be set and cleared in the same edit`);
        }
        if (clear.includes("title"))
          throw new InvalidParams("title must not be empty; a reference cannot lose its title");
        const edits = validateInboxEdits(typedFields);
        for (const name of clear) edits[name] = null;
        // One work, one record: the same refusal imports.update gives, naming the source that holds the identifier.
        const current = sourceFieldsInForce(opened.catalog.state, source.id);
        for (const scheme of IDENTIFIER_SCHEMES) {
          const value = edits[scheme];
          // An identifier the reference already carries is not a second record of the work.
          if (typeof value !== "string" || current[scheme] === value) continue;
          const holder = identifierHolder(scheme, value, "", [params.qualifiedRef]);
          if (holder !== undefined) throw alreadyBelongs(scheme, value, holder);
        }
        const changes = planChanges(current, edits, SOURCE_EDIT_FIELDS);
        // Keywords stay declared labels (ADR-0011): a person adds, nothing is removed or rewritten.
        const declared = sourceView(opened.catalog, location.id, source).keywords;
        const manual = manualKeywordsOf(location.root);
        const printed = withManualKeywords(declared, manual.get(params.qualifiedRef) ?? []);
        // A keyword the library holds elsewhere attaches to this reference like a new one (ADR-0057 decision 9,
        // amended 2026-11-02); only one this reference already has is refused, and the whole request with it.
        const { added: additions, has } = keywordsToAdd(typedKeywords ?? [], printed);
        if (has !== undefined)
          throw refusal("duplicate_keyword", `"{form}" is already a keyword of this reference`, {
            form: has.form,
          });
        const writtenForms = new Set(listKeywordAssertions(location.root).map((x) => x.form));
        const ts = options.now().toISOString();
        if (changes.length > 0) {
          const written = await recordSourceEdit(location.root, {
            sourceId: ref.sourceId,
            actor: { id: person },
            ts,
            changes,
          });
          if (!written.accepted)
            throw refused(written.problems, refusal("rejected", "the edit was refused"));
        }
        for (const { label, form } of additions)
          if (writtenForms.has(form))
            await attachExistingKeyword(location.root, {
              label,
              form,
              ref: params.qualifiedRef,
              by: person,
              ts,
            });
          else
            await recordManualKeyword(location.root, {
              label,
              refs: [params.qualifiedRef],
              by: person,
              ts,
            });
        if (changes.length > 0 || additions.length > 0) options.changed(location.id);
        return this.source({ qualifiedRef: params.qualifiedRef });
      });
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
    /** The references made of several records, and the refs joined to each. */
    joined: (): Methods["library.merge.list"]["result"]["joined"] =>
      openPath().flatMap(({ location, catalog }) =>
        [
          ...new Set(
            joinsInForce(catalog.state.identityEvents).map(({ to }) => catalog.resolve(to)),
          ),
        ]
          .filter((id) => catalog.source(id) !== undefined)
          .map((id) => ({
            qualifiedRef: qualifyRef(location.id, id),
            others: catalog
              .idsOf(id)
              .filter((one) => one !== id)
              .map((one) => qualifyRef(location.id, one)),
          })),
      ),
    /** Every ref a reference is known by: its own first, then the ones of the references joined with it. */
    refsOf(qualifiedRef: string): string[] {
      const { opened, source } = editable(qualifiedRef);
      return opened.catalog.idsOf(source.id).map((id) => qualifyRef(opened.location.id, id));
    },

    /** The person's edits of one reference, oldest first: what each field said before and says after. */
    sourceHistory: (
      params: Methods["library.source.history"]["params"],
    ): Methods["library.source.history"]["result"] => {
      const { opened, source } = editable(params.qualifiedRef);
      return {
        qualifiedRef: params.qualifiedRef,
        entries: sourceEditHistory(opened.catalog.state.sourceEdits, source.id).map((entry) => ({
          ...entry,
          from: entry.from,
          to: entry.to,
        })),
        retractions: opened.catalog.state.retractionDecisions
          .filter((decision) => decision.sourceId === source.id)
          .map(({ decision, reportedBy, actor, ts, reason }) => ({
            accepted: decision === "accepted",
            by: [...reportedBy],
            actor: actor.id,
            at: ts,
            ...(reason === undefined ? {} : { reason }),
          })),
        records: opened.catalog.joinsOf(source.id).map(({ event }, index) => ({
          before: index + 1,
          after: index + 2,
          actor: event.actor.id,
          at: event.ts,
        })),
      };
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
        if (!usable(from) || !usable(to)) throw refusal("rejected", "the library is not available");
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
      if (!usable(location)) throw refusal("rejected", "the library is not available");
      if (location.policy?.read_only === true)
        throw refusal("read_only_library", "library {libraryId} is read-only", {
          libraryId: params.libraryId,
        });
      const root = location.root;
      if (extname(params.path).toLowerCase() === ".pdf") {
        const imported = await importPdf(params, root);
        announceDocuments(params.libraryId, imported.documents - imported.alreadyInInbox);
        return imported;
      }
      return domainAsync(async () => {
        // S13: the app chose this file, so it may sit outside the project.
        const file = importPath(options.projectDir, params.path, true);
        const format = params.format ?? FORMAT_OF_EXTENSION[extname(file).toLowerCase()];
        if (format === undefined)
          throw refusal("rejected", "unknown format; name bibtex, ris or csl-json");
        const stat = lstatSync(file);
        if (!stat.isFile()) throw refusal("rejected", "not a file");
        if (stat.size > MAX_IMPORT_BYTES) throw refusal("rejected", "the file is too large");
        // S14: an entry is a document to review, never admitted here. A person promotes it (imports.promote).
        const ingested = ingest(format, readFileSync(file, "utf8"), {
          inputName: params.path,
        });
        const held = recordInboxDocuments(
          workspace,
          ingested.entries.map((entry) => ({
            format,
            source: params.path,
            libraryId: params.libraryId,
            adapterVersion: ingested.adapterVersion,
            payloadHash: ingested.payloadHash,
            entry,
          })),
          IMPORT_ACTOR,
          options.now().toISOString(),
        );
        announceDocuments(params.libraryId, held.documentIds.length - held.existing);
        return {
          importIds: [],
          format,
          entries: ingested.entries.length,
          admitted: [],
          matched: [],
          degraded: [],
          conflicts: [],
          problems: [
            ...ingested.problems,
            ...ingested.entries.flatMap((entry) =>
              entry.problems.map(
                (problem) => `${entry.key ?? `entry ${entry.position}`}: ${problem}`,
              ),
            ),
          ],
          documentIds: held.documentIds,
          documents: held.documentIds.length,
          identified: held.documents.filter((document) => document.outcome === "identified").length,
          nothingRead: held.documents.filter((document) => document.outcome === "nothing").length,
          alreadyInInbox: held.existing,
        };
      });
    },

    /** The documents to review, one row each, waiting or promoted (S14). */
    importsList(): Methods["imports.list"]["result"] {
      const records = inboxRecords(workspace);
      const holders = records.some((record) => record.promotion === undefined)
        ? identifiersHeld()
        : new Map<string, string[]>();
      return {
        documents: records.map((record) => {
          const row = inboxRow(record);
          if (row.state !== "waiting") return row;
          for (const scheme of IDENTIFIER_SCHEMES) {
            const value = row.fields[scheme];
            if (value === undefined || value.trim() === "") continue;
            // Another library may have the same work under the same identifier: one answer is for all of them.
            const refs = holders.get(`${scheme} ${identifierKey(scheme, value)}`) ?? [];
            const [qualifiedRef] = refs.some((ref) => record.apart.includes(ref)) ? [] : refs;
            if (qualifiedRef !== undefined && qualifiedRef !== row.excludedFrom?.qualifiedRef)
              return { ...row, heldBy: { scheme, qualifiedRef } };
          }
          const asked = record.questions.find(
            ({ qualifiedRef }) => !record.apart.includes(qualifiedRef),
          );
          return asked === undefined
            ? row
            : {
                ...row,
                heldBy: { scheme: asked.likeness, qualifiedRef: asked.qualifiedRef },
              };
        }),
      };
    },

    /** A person's edit of a waiting document. Validated here; nothing is written to a library. */
    importsUpdate(
      params: Methods["imports.update"]["params"],
    ): Methods["imports.update"]["result"] {
      const record = inboxRecord(workspace, params.id);
      if (record === undefined)
        throw refusal("not_found", "unknown document: {id}", { id: params.id });
      if (record.promotion !== undefined)
        throw refusal(
          "rejected",
          "{id} is already in {libraryId} as {sourceId}; it is no longer edited here",
          {
            id: params.id,
            libraryId: record.promotion.libraryId,
            sourceId: record.promotion.sourceId,
          },
        );
      const edits = validateInboxEdits(params.fields);
      // One work, one record: a DOI or ISBN this document takes must not already be held by a library source
      // or by another waiting document (the same work would be kept twice).
      for (const scheme of IDENTIFIER_SCHEMES) {
        const value = edits[scheme];
        if (typeof value !== "string") continue;
        const holder = identifierHolder(scheme, value, params.id, record.apart);
        if (holder !== undefined) throw alreadyBelongs(scheme, value, holder);
      }
      if (Object.keys(edits).length > 0)
        recordInboxEdit(workspace, params.id, edits, IMPORT_ACTOR, options.now().toISOString());
      const updated = inboxRecord(workspace, params.id);
      if (updated === undefined)
        throw refusal("not_found", "unknown document: {id}", { id: params.id });
      return inboxRow(updated);
    },

    /** The works a waiting document may be, by the title the person typed (ADR-0010: they are only proposed). */
    importsFindWorks: (
      params: Methods["imports.findWorks"]["params"],
    ): Promise<Methods["imports.findWorks"]["result"]> =>
      domainAsync(async () => {
        const record = inboxRecord(workspace, params.id);
        if (record === undefined)
          throw refusal("not_found", "unknown document: {id}", { id: params.id });
        if (record.promotion !== undefined)
          throw refusal("rejected", "{id} is already in a library", { id: params.id });
        const asked = await askWhichWork(
          workspace,
          params.id,
          params.title,
          inboxEffectiveFields(record).authors?.[0],
          options.http ?? refusingHttp(),
          options.now().toISOString(),
        );
        if (asked === "no_grant") throw noNetworkGrant();
        if (asked === "unreachable")
          throw refusal("offline", "offline: Crossref did not answer; try again later");
        options.changed(record.document.libraryId);
        return inboxRow(inboxRecord(workspace, params.id) ?? record);
      }),

    /** A person says which of the works found by its title a waiting document is, or that it is none of them. */
    importsSettle(
      params: Methods["imports.settle"]["params"],
    ): Methods["imports.settle"]["result"] {
      const record = inboxRecord(workspace, params.id);
      if (record === undefined)
        throw refusal("not_found", "unknown document: {id}", { id: params.id });
      if (record.promotion !== undefined || record.candidates.length === 0)
        throw refusal("rejected", "nothing waits for an answer on {id}", { id: params.id });
      const work = record.candidates.find(({ doi }) => doi === params.doi);
      if ((params.answer === "work") !== (work !== undefined))
        throw refusal("rejected", "name one of the works found");
      recordInboxSettlement(workspace, params.id, {
        answer: params.answer,
        ...(work === undefined ? {} : { work }),
        by: IMPORT_ACTOR,
        ts: options.now().toISOString(),
      });
      options.changed(record.document.libraryId);
      return inboxRow(inboxRecord(workspace, params.id) ?? record);
    },

    /** A person says that a waiting document and a reference are two works. Nothing is written to a library. */
    importsKeepApart(
      params: Methods["imports.keepApart"]["params"],
    ): Methods["imports.keepApart"]["result"] {
      const record = inboxRecord(workspace, params.id);
      if (record === undefined)
        throw refusal("not_found", "unknown document: {id}", { id: params.id });
      if (record.promotion !== undefined)
        throw refusal("rejected", "{id} is already in a library", { id: params.id });
      editable(params.qualifiedRef);
      if (!record.apart.includes(params.qualifiedRef))
        recordInboxApart(
          workspace,
          params.id,
          params.qualifiedRef,
          IMPORT_ACTOR,
          options.now().toISOString(),
        );
      options.changed(record.document.libraryId);
      return inboxRow(inboxRecord(workspace, params.id) ?? record);
    },

    /**
     * The metadata providers' answer for one DOI (S14), so the editor can offer to fill the rest of the
     * fields. Crossref is the DOI's own registry and is asked first; OpenAlex knows DOIs of other agencies.
     * Only the fields the library stores come back, and a record that does not know a field leaves it
     * absent instead of inventing it (ADR-0005). Nothing is written here.
     */
    async importsLookupDoi(
      params: Methods["imports.lookupDoi"]["params"],
    ): Promise<Methods["imports.lookupDoi"]["result"]> {
      return domainAsync(async () => {
        const normal = normalizeIdentifier("doi", params.doi);
        if (normal === undefined) throw new InvalidParams(`"${params.doi}" is not a valid DOI`);
        const found = await lookupDoiFields(normal.value, options.http ?? refusingHttp());
        if (found.status === "invalid")
          throw new InvalidParams(`"${params.doi}" is not a valid DOI`);
        if (found.status === "no_grant") throw noNetworkGrant();
        if (found.status === "unreachable")
          throw refusal(
            "offline",
            "offline: provider unreachable; check the network connection ({reason})",
            { reason: found.reason },
          );
        const { providers, problems } = found;
        return found.status === "found"
          ? {
              status: "found",
              doi: normal.value,
              providers,
              provider: found.provider,
              fields: found.fields,
              problems,
            }
          : { status: "nothing_found", doi: normal.value, providers, fields: {}, problems };
      });
    },

    /** What finds a reference to add; a reference the project's libraries hold already is named instead. */
    async referenceFind(
      params: Methods["library.reference.find"]["params"],
    ): Promise<Methods["library.reference.find"]["result"]> {
      const text = params.text.trim();
      if (text === "") throw new InvalidParams("params.text: must not be empty");
      const sought = readSought(text);
      const held = (fields: { doi?: string; isbn?: string }, title: string) => {
        for (const scheme of IDENTIFIER_SCHEMES) {
          const value = fields[scheme];
          const holder = value === undefined ? undefined : libraryHolder(scheme, value);
          if (holder !== undefined)
            return {
              status: "known" as const,
              fields: {},
              known: { qualifiedRef: holder.ref, libraryName: holder.label, title: holder.title },
            };
        }
        const view = openPath()
          .flatMap((l) => sourceViews(l.catalog, l.location.id).map((v) => ({ v, l })))
          .find(({ v }) => title !== "" && sameTitle(v.title, title));
        return view === undefined
          ? undefined
          : {
              status: "known" as const,
              fields: {},
              known: {
                qualifiedRef: view.v.qualifiedRef,
                libraryName: view.l.location.name ?? view.l.location.id,
                title: view.v.title,
              },
            };
      };
      const known =
        sought.kind === "title"
          ? held({}, sought.value)
          : held({ [sought.kind]: sought.value }, "");
      if (known !== undefined) return known;
      const found = await findReference(sought, options.http ?? refusingHttp());
      if (found.status === "no_grant") throw noNetworkGrant();
      if (found.status === "unreachable")
        throw refusal(
          "offline",
          "offline: provider unreachable; check the network connection ({reason})",
          { reason: found.reason },
        );
      if (found.status === "nothing_found") return { status: "nothing_found", fields: {} };
      return (
        held(found.fields, "") ?? {
          status: "found",
          provider: found.provider,
          fields: found.fields,
        }
      );
    },

    /** One reference a person adds, through the same documents and admission as an import. */
    async referenceAdd(
      params: Methods["library.reference.add"]["params"],
    ): Promise<Methods["library.reference.add"]["result"]> {
      const location = find(params.libraryId);
      if (!usable(location)) throw refusal("rejected", "the library is not available");
      if (location.policy?.read_only === true)
        throw refusal("read_only_library", "library {libraryId} is read-only", {
          libraryId: params.libraryId,
        });
      const checked = Object.fromEntries(
        Object.entries(validateInboxEdits(params.fields)).filter(([, value]) => value !== null),
      );
      if (typeof checked.title !== "string") throw new InvalidParams("title must not be empty");
      for (const scheme of IDENTIFIER_SCHEMES) {
        const value = checked[scheme];
        if (typeof value !== "string") continue;
        const holder = identifierHolder(scheme, value, "");
        if (holder !== undefined) throw alreadyBelongs(scheme, value, holder);
      }
      const ts = options.now().toISOString();
      const raw = JSON.stringify(checked);
      const hashOf = (text: string) => `sha256:${createHash("sha256").update(text).digest("hex")}`;
      const { documentIds } = recordInboxDocuments(
        workspace,
        [
          {
            format: "csl-json",
            source: ADDED_BY_HAND,
            libraryId: params.libraryId,
            adapterVersion: ADDED_BY_HAND,
            // Two references added one after the other with the same words are two acts.
            payloadHash: hashOf(`${raw}\n${randomUUID()}`),
            entry: { position: 0, raw, rawHash: hashOf(raw), fields: checked, problems: [] },
          },
        ],
        person,
        ts,
      );
      const id = documentIds[0] as string;
      try {
        const { sourceId } = await this.importsPromote({ id, libraryId: params.libraryId });
        return {
          libraryId: params.libraryId,
          sourceId,
          qualifiedRef: qualifyRef(params.libraryId, sourceId),
        };
      } catch (error) {
        // Refused by the library: the document made for this act does not stay to be reviewed.
        discardInboxDocument(workspace, id, person, ts);
        throw error;
      }
    },

    /**
     * Move one waiting document into a library through the admission an import uses (S14). A read-only
     * library and a document the library already holds are refused, and nothing is written for either.
     */
    async importsPromote(
      params: Methods["imports.promote"]["params"],
    ): Promise<Methods["imports.promote"]["result"]> {
      return domainAsync(async () => {
        const record = inboxRecord(workspace, params.id);
        if (record === undefined)
          throw refusal("not_found", "unknown document: {id}", { id: params.id });
        if (record.promotion !== undefined)
          throw refusal("rejected", "{id} is already in {libraryId} as {sourceId}", {
            id: params.id,
            libraryId: record.promotion.libraryId,
            sourceId: record.promotion.sourceId,
          });
        const location = find(params.libraryId);
        if (!usable(location)) throw refusal("rejected", "the library is not available");
        if (location.policy?.read_only === true)
          throw refusal("read_only_library", "library {libraryId} is read-only", {
            libraryId: params.libraryId,
          });
        // A reference the person excluded from this very library comes back as itself, not as a duplicate.
        if (record.document.excludedFrom?.libraryId === params.libraryId) {
          const restored = await restoreExcluded(record, location, params.id);
          if (restored !== undefined) return restored;
        }
        const root = location.root;
        const { document } = record;
        // The person chose this document: an entry without an identifier is admitted as read, not held back.
        // What the person said is another work is not compared with it.
        const policy = {
          admitWithoutIdentifier: true,
          distinctFrom: record.apart
            .map((ref) => parseQualifiedRef(ref))
            .filter(({ libraryId }) => libraryId === params.libraryId)
            .map(({ sourceId }) => sourceId),
        };
        const read = inboxEffectiveFields(record);
        // A PDF that said nothing keeps its file name as its title: the library cannot hold an untitled source,
        // and the reference's metadata is filled in afterwards (S14).
        const titled =
          document.format === "pdf" && !(typeof read.title === "string" && read.title.trim() !== "")
            ? { ...read, title: basename(document.source, extname(document.source)) }
            : read;
        const entry: IngestedEntry = {
          position: document.position,
          ...(document.entryKey === undefined ? {} : { key: document.entryKey }),
          raw: document.raw,
          rawHash: document.rawHash,
          fields: titled,
          problems: [],
        };
        const state = loadLibraryState(root);
        const decision = resolveEntry({ entry, existing: state.sources, policy });
        // Held back for a reference: the question stays with the document, for the person to answer (ADR-0005).
        const candidates =
          decision.kind === "reuse"
            ? [decision]
            : decision.kind === "pending"
              ? decision.candidates
              : [];
        if (candidates.length > 0) {
          recordInboxQuestions(
            workspace,
            params.id,
            candidates.map(({ sourceId, evidence }) => ({
              qualifiedRef: qualifyRef(params.libraryId, sourceId),
              likeness: likenessOf(evidence),
            })),
            IMPORT_ACTOR,
            options.now().toISOString(),
          );
          options.changed(params.libraryId);
        }
        if (decision.kind === "reuse")
          throw refusal("duplicate", "{id} is already in {libraryId} as {sourceId}", {
            id: params.id,
            libraryId: params.libraryId,
            sourceId: decision.sourceId,
          });
        if (decision.kind === "pending")
          throw refusal("rejected", "{libraryId} cannot take {id} alone: {reason}", {
            libraryId: params.libraryId,
            id: params.id,
            reason: `${decision.reason}${decision.detail === undefined ? "" : ` (${decision.detail})`}`,
          });
        const importId = `I-${String(loadCatalogState(root).state.imports.length + 1).padStart(4, "0")}`;
        const outcome = await admitImport({
          root,
          importId,
          // A PDF is admitted as the CSL-JSON entry it was read into, exactly as a folder import admits it.
          format: document.format === "pdf" ? "csl-json" : document.format,
          adapterVersion: document.adapterVersion,
          payloadHash: document.payloadHash,
          inputName: document.source,
          entries: [entry],
          state,
          policy,
          actor: { id: IMPORT_ACTOR },
          ts: options.now().toISOString(),
        });
        const admitted = outcome.entries[0];
        if (!outcome.accepted || admitted?.action !== "admitted-new" || !admitted.sourceId)
          throw refused(
            outcome.problems,
            refusal("rejected", "the library did not take the document"),
          );
        // A PDF document brings its file: the bytes held in the inbox are attached to the new source.
        const pdf = inboxAssetBytes(workspace, document);
        const attachProblem =
          pdf === undefined
            ? undefined
            : await attachPromotedPdf({
                root,
                sourceId: admitted.sourceId,
                bytes: pdf,
                retrievedFrom: document.source,
                ts: options.now().toISOString(),
              });
        // The source exists from here on, so the document leaves the waiting list whatever the attach said.
        recordInboxPromotion(workspace, params.id, {
          libraryId: params.libraryId,
          sourceId: admitted.sourceId,
          importId,
          by: IMPORT_ACTOR,
          ts: options.now().toISOString(),
        });
        options.changed(params.libraryId);
        if (attachProblem !== undefined)
          throw refusal(
            "rejected",
            "{id} was added as {sourceId}, but its PDF could not be attached: {problem}",
            { id: params.id, sourceId: admitted.sourceId, problem: attachProblem },
          );
        return {
          id: params.id,
          libraryId: params.libraryId,
          sourceId: admitted.sourceId,
          importId,
        };
      });
    },

    /** A reference leaves the reading view and waits in Documents to review (ADR-0058). Reversible with imports.promote. */
    sourceExclude(
      params: Methods["library.source.exclude"]["params"],
    ): Promise<Methods["library.source.exclude"]["result"]> {
      return domainAsync(async () => {
        const done = await excludeSource(params.qualifiedRef, params.reason);
        return {
          id: done.document.id,
          qualifiedRef: params.qualifiedRef,
          libraryId: done.location.id,
          sourceId: done.sourceId,
          exclusionId: done.exclusionId,
          dependants: done.dependants,
        };
      });
    },

    /** Excluded and discarded in one act (ADR-0058). Refused when the ledger rests on the reference. */
    sourceDelete(
      params: Methods["library.source.delete"]["params"],
    ): Promise<Methods["library.source.delete"]["result"]> {
      return domainAsync(async () => {
        if (params.confirm !== true)
          throw new InvalidParams("params.confirm: deleting a reference needs confirm: true");
        const { opened, source } = editable(params.qualifiedRef);
        refuseReadOnly(opened.location, "be deleted");
        const dependants = await dependantsOf(
          workspace,
          opened.location.root,
          source.id,
          opened.location.id,
        );
        if (hasLedgerDependants(dependants)) throw cannotDelete(params.qualifiedRef, dependants);
        const done = await excludeSource(params.qualifiedRef, undefined);
        await deleteFromLibrary(done.location, done.sourceId, done.document.id);
        const gone = discardInboxDocument(
          workspace,
          done.document.id,
          person,
          options.now().toISOString(),
        );
        return {
          qualifiedRef: params.qualifiedRef,
          id: done.document.id,
          exclusionId: done.exclusionId,
          bytesDeleted: gone.bytesDeleted,
          keptNotes: [...dependants.notes],
        };
      });
    },

    /** A waiting document is removed for good (ADR-0058); an excluded reference is deleted from its library too. */
    importsDiscard(
      params: Methods["imports.discard"]["params"],
    ): Promise<Methods["imports.discard"]["result"]> {
      return domainAsync(async () => {
        const record = inboxRecord(workspace, params.id);
        if (record === undefined)
          throw refusal("not_found", "unknown document: {id}", { id: params.id });
        if (record.promotion !== undefined)
          throw refusal(
            "rejected",
            "{id} is already in {libraryId} as {sourceId}: exclude or delete it from there",
            {
              id: params.id,
              libraryId: record.promotion.libraryId,
              sourceId: record.promotion.sourceId,
            },
          );
        const from = record.document.excludedFrom;
        let deletedFromLibrary = false;
        let keptNotes: { id: string; notePath: string }[] = [];
        if (from !== undefined) {
          const location = find(from.libraryId);
          if (
            usable(location) &&
            exclusionsInForce(loadCatalogState(location.root).state.exclusions).get(from.sourceId)
              ?.op === "exclude"
          ) {
            refuseReadOnly(location, "be deleted");
            const qualified = qualifyRef(from.libraryId, from.sourceId);
            const dependants = await dependantsOf(
              workspace,
              location.root,
              from.sourceId,
              location.id,
            );
            if (hasLedgerDependants(dependants)) throw cannotDelete(qualified, dependants);
            keptNotes = [...dependants.notes];
            await deleteFromLibrary(location, from.sourceId, params.id);
            deletedFromLibrary = true;
          }
        }
        const gone = discardInboxDocument(
          workspace,
          params.id,
          person,
          options.now().toISOString(),
        );
        options.changed(record.document.libraryId);
        return { id: params.id, bytesDeleted: gone.bytesDeleted, deletedFromLibrary, keptNotes };
      });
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

    /** The library a folder import targets, and whether it may be written. */
    /** The libraries on the project's path that can be written to, in path order. */
    writableTargets(): { id: string; root: string }[] {
      return pathState()
        .path.filter((location) => usable(location) && location.policy?.read_only !== true)
        .map((location) => ({ id: location.id, root: location.root as string }));
    },

    importTarget(libraryId: string): { root: string; readOnly: boolean } {
      const location = find(libraryId);
      if (!usable(location)) throw refusal("rejected", "the library is not available");
      return { root: location.root, readOnly: location.policy?.read_only === true };
    },
  };
}
export type LibraryService = ReturnType<typeof createLibraryService>;
