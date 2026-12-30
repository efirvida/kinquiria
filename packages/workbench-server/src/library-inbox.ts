import { randomUUID } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { basename, dirname, extname } from "node:path";
import { contentHash } from "@kinquiria/core/content-hash";
import { importFolder, importPath, registerPdfExtractor } from "@kinquiria/harness";
import {
  ASSET_MEDIA_TYPE,
  admitImport,
  attachFullText,
  discardInboxDocument,
  type InboxDraft,
  type InboxLikeness,
  type InboxRecord,
  type IngestedEntry,
  inboxAssetBytes,
  inboxEffectiveFields,
  inboxRecord,
  inboxRecords,
  inboxTypedFields,
  ingest,
  LibraryCatalog,
  loadCatalogState,
  loadLibraryState,
  normalizeIdentifier,
  parseQualifiedRef,
  qualifyRef,
  readAsset,
  recordInboxApart,
  recordInboxDocuments,
  recordInboxEdit,
  recordInboxPromotion,
  recordInboxQuestions,
  recordInboxSettlement,
  resolveEntry,
  SourceIndex,
  storeAsset,
} from "@kinquiria/library";
import { refusingHttp } from "./discover.js";
import { lookupDoiFields, noNetworkGrant, storedFields } from "./doi-lookup.js";
import { domainAsync, InvalidParams, refusal } from "./errors.js";
import { pdfToReview } from "./folder-import.js";
import {
  alreadyBelongs,
  IDENTIFIER_SCHEMES,
  type IdentifierScheme,
  IMPORT_ACTOR,
  identifierKey,
  type LibraryServiceOptions,
  refused,
  usable,
  validateInboxEdits,
} from "./library-common.js";
import type { LibraryRemoval } from "./library-removal.js";
import type { LibraryShelves } from "./library-shelves.js";
import { filesOf } from "./library-sources.js";
import type { Methods } from "./methods.js";
import { agreement, askWhichWork } from "./title-search.js";

/** An import file larger than this is refused before it is read. */
const MAX_IMPORT_BYTES = 16 * 1024 * 1024;

const FORMAT_OF_EXTENSION: Readonly<
  Record<string, Methods["library.importFile"]["params"]["format"]>
> = {
  ".bib": "bibtex",
  ".ris": "ris",
  ".json": "csl-json",
};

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

/** What the resolver found in common, as the person is told it: the strongest of the signals. */
function likenessOf(evidence: readonly string[]): InboxLikeness {
  if (evidence.some((item) => item.startsWith("doi:"))) return "doi";
  if (evidence.some((item) => item.startsWith("isbn:"))) return "isbn";
  return evidence.includes("title-key-equal") ? "title" : "authors";
}

/** One document as the documents-to-review list shows it: what it says now, and where it came from. */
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
    ...(document.asset === undefined ? {} : { hasPdf: true as const }),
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

/** The origin and the adapter recorded for a reference a person added without a file. */
const ADDED_BY_HAND = "added by hand";

/** Documents to review: what was brought in and waits for a person before it is a reference of a library. */
export function createLibraryInbox(
  options: LibraryServiceOptions,
  shelves: LibraryShelves,
  removal: LibraryRemoval,
) {
  const { editable, identifierHolder, pathState, person, workspace, writable } = shelves;
  const { restoreExcluded } = removal;
  const rowOf = (record: InboxRecord): InboxRow => {
    const row = inboxRow(record);
    const comesWith = row.state === "waiting" ? options.comesWith?.(row.id) : undefined;
    return comesWith === undefined ? row : { ...row, comesWith };
  };
  /**
   * One PDF, read for its identity and kept in the documents to review (S14): offline, so the local reader
   * is used and no provider is asked. Nothing is admitted into a library; a person promotes the document.
   */
  /** New documents are waiting for review: the window that lists them is told, as it is for every other change. */
  function announceDocuments(libraryId: string, added: number): void {
    if (added > 0) options.changed(libraryId);
  }

  function holdDocuments(libraryId: string, drafts: readonly InboxDraft[]) {
    writable(libraryId);
    const held = recordInboxDocuments(workspace, drafts, IMPORT_ACTOR, options.now().toISOString());
    announceDocuments(libraryId, held.created + held.pdfs);
    return held;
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

  /** The same, for those that may bring the PDF that was missing when they were read before. */
  async function holdWithPdfs(libraryId: string, drafts: readonly InboxDraft[]) {
    const held = holdDocuments(libraryId, drafts);
    let { pdfs } = held;
    for (const { draft, promotion } of held.promoted) {
      const { bytes, source } = drafts[draft] ?? {};
      const location = pathState().path.find(({ id }) => id === promotion.libraryId);
      if (bytes === undefined || location === undefined || !usable(location)) continue;
      if (!lacksPdfIn()(qualifyRef(promotion.libraryId, promotion.sourceId))) continue;
      const problem = await attachPromotedPdf({
        root: location.root,
        sourceId: promotion.sourceId,
        bytes,
        retrievedFrom: source ?? "",
        ts: options.now().toISOString(),
      });
      if (problem !== undefined) continue;
      pdfs++;
      options.changed(promotion.libraryId);
    }
    return { ...held, pdfs };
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

  /** Whether a reference that can be changed has no PDF. Each library is opened once. */
  function lacksPdfIn(): (qualifiedRef: string) => boolean {
    const open = new Map<string, LibraryCatalog | undefined>();
    const path = pathState().path;
    return (qualifiedRef) => {
      const { libraryId, sourceId } = parseQualifiedRef(qualifiedRef);
      if (!open.has(libraryId)) {
        const location = path.find(({ id }) => id === libraryId);
        open.set(
          libraryId,
          location !== undefined && usable(location) && location.policy?.read_only !== true
            ? LibraryCatalog.open(location.root)
            : undefined,
        );
      }
      const catalog = open.get(libraryId);
      return (
        catalog?.source(sourceId) !== undefined &&
        !filesOf(catalog, sourceId).some(({ kind }) => kind === "PDF")
      );
    };
  }

  return {
    methods: {
      /**
       * Admit the entries of one reference file through ingest, resolve and admit, the path
       * `importRun` takes for a saved search. Offline; additive; a possible duplicate stays pending.
       */
      async importFile(
        params: Methods["library.importFile"]["params"],
      ): Promise<Methods["library.importFile"]["result"]> {
        const { root } = writable(params.libraryId);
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
          const held = holdDocuments(
            params.libraryId,
            ingested.entries.map((entry) => ({
              format,
              source: params.path,
              libraryId: params.libraryId,
              adapterVersion: ingested.adapterVersion,
              payloadHash: ingested.payloadHash,
              entry,
            })),
          );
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
            identified: held.documents.filter((document) => document.outcome === "identified")
              .length,
            nothingRead: held.documents.filter((document) => document.outcome === "nothing").length,
            alreadyInInbox: held.existing,
          };
        });
      },

      /** Keeps entries read elsewhere as documents to review for a library that takes them (S14). */
      holdWithPdfs,

      /**
       * Where the documents went, as things are now, with the PDFs that the reference has there; `waits`: it is still here, or
       * its library cannot be opened.
       */
      whereabouts() {
        const records = new Map(inboxRecords(workspace).map((one) => [one.document.id, one]));
        const { path } = pathState();
        const open = new Map<string, LibraryCatalog>();
        return (id: string) => {
          const record = records.get(id);
          if (record === undefined) return undefined;
          const { libraryId, sourceId } = record.promotion ?? {};
          const location = path.find((one) => one.id === libraryId);
          if (libraryId === undefined || sourceId === undefined) return "waits" as const;
          if (location === undefined || !usable(location)) return "waits" as const;
          const { root } = location;
          const catalog = open.get(libraryId) ?? LibraryCatalog.open(root);
          open.set(libraryId, catalog);
          return {
            libraryId,
            ref: qualifyRef(libraryId, sourceId),
            pdfs: filesOf(catalog, sourceId).flatMap(({ kind, byteHash }) =>
              kind === "PDF" ? [byteHash] : [],
            ),
            bytesOf: (hash: string): Uint8Array => readAsset(root, hash),
          };
        };
      },

      /** The documents to review, one row each, waiting or promoted (S14). */
      importsList(): Methods["imports.list"]["result"] {
        const records = inboxRecords(workspace);
        const holders = records.some((record) => record.promotion === undefined)
          ? identifiersHeld()
          : new Map<string, string[]>();
        const lacksPdf = lacksPdfIn();
        const takes = (qualifiedRef: string) => {
          const at = pathState().path.find(
            ({ id }) => id === parseQualifiedRef(qualifiedRef).libraryId,
          );
          return at !== undefined && usable(at) && at.policy?.read_only !== true;
        };
        const heldBy = (row: InboxRow, scheme: InboxLikeness, qualifiedRef: string) => ({
          ...row,
          heldBy: {
            scheme,
            qualifiedRef,
            ...(row.hasPdf === true && lacksPdf(qualifiedRef) ? { lacksPdf: true as const } : {}),
            ...(row.comesWith !== undefined && takes(qualifiedRef)
              ? { takesNotes: true as const }
              : {}),
          },
        });
        return {
          documents: records.map((record) => {
            const row = rowOf(record);
            if (row.state !== "waiting") return row;
            for (const scheme of IDENTIFIER_SCHEMES) {
              const value = row.fields[scheme];
              if (value === undefined || value.trim() === "") continue;
              // Another library may have the same work under the same identifier: one answer is for all of them.
              const refs = holders.get(`${scheme} ${identifierKey(scheme, value)}`) ?? [];
              const [qualifiedRef] = refs.some((ref) => record.apart.includes(ref)) ? [] : refs;
              if (qualifiedRef !== undefined && qualifiedRef !== row.excludedFrom?.qualifiedRef)
                return heldBy(row, scheme, qualifiedRef);
            }
            const asked = record.questions.find(
              ({ qualifiedRef }) => !record.apart.includes(qualifiedRef),
            );
            return asked === undefined ? row : heldBy(row, asked.likeness, asked.qualifiedRef);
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
        return rowOf(updated);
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
          return rowOf(inboxRecord(workspace, params.id) ?? record);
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
        return rowOf(inboxRecord(workspace, params.id) ?? record);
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
        return rowOf(inboxRecord(workspace, params.id) ?? record);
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

      /**
       * Move one waiting document into a library through the admission an import uses (S14). A read-only
       * library and a document the library already holds are refused, and nothing is written for either.
       */
      async importsPromote(
        params: Methods["imports.promote"]["params"],
        /** What was read once for several: the library, and the documents. */
        read?: {
          readonly location: ReturnType<typeof writable>;
          readonly records: ReadonlyMap<string, InboxRecord>;
        },
      ): Promise<Methods["imports.promote"]["result"]> {
        return domainAsync(async () => {
          const record = read?.records.get(params.id) ?? inboxRecord(workspace, params.id);
          if (record === undefined)
            throw refusal("not_found", "unknown document: {id}", { id: params.id });
          if (record.promotion !== undefined)
            throw refusal("rejected", "{id} is already in {libraryId} as {sourceId}", {
              id: params.id,
              libraryId: record.promotion.libraryId,
              sourceId: record.promotion.sourceId,
            });
          const location = read?.location ?? writable(params.libraryId);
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
          const said = inboxEffectiveFields(record);
          // A PDF that said nothing keeps its file name as its title: the library cannot hold an untitled source,
          // and the reference's metadata is filled in afterwards (S14).
          const titled =
            document.format === "pdf" &&
            !(typeof said.title === "string" && said.title.trim() !== "")
              ? { ...said, title: basename(document.source, extname(document.source)) }
              : said;
          const entry: IngestedEntry = {
            position: document.position,
            ...(document.entryKey === undefined ? {} : { key: document.entryKey }),
            raw: document.raw,
            rawHash: document.rawHash,
            fields: titled,
            problems: [],
          };
          const state = loadLibraryState(root);
          const decision = resolveEntry({
            entry,
            existing: new SourceIndex(state.sources),
            policy,
          });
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
          if (decision.kind === "pending") {
            const why = `${decision.reason}${decision.detail === undefined ? "" : ` (${decision.detail})`}`;
            // Compared with a reference that it may be: the person answers, on the card of the document.
            if (candidates.length > 0)
              throw refusal("may_be_known", "{id} may be a work that {libraryId} has: {why}", {
                libraryId: params.libraryId,
                id: params.id,
                why,
              });
            throw refusal("rejected", "{libraryId} cannot take {id} alone: {reason}", {
              libraryId: params.libraryId,
              id: params.id,
              reason: why,
            });
          }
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

      /** The PDF of a waiting document, and the notes it came with, go to the reference that the document is; it stops waiting. */
      joinToReference(id: string, held: InboxRow["heldBy"]): Promise<void> {
        return domainAsync(async () => {
          const record = inboxRecord(workspace, id);
          const bytes = record && inboxAssetBytes(workspace, record.document);
          if (record === undefined || record.promotion !== undefined || held === undefined)
            throw refusal("not_found", "unknown document: {id}", { id });
          const bringsPdf = bytes !== undefined && held.lacksPdf === true;
          if (!bringsPdf && held.takesNotes !== true)
            throw refusal("rejected", "{reference} takes no PDF from this document", {
              reference: held.qualifiedRef,
            });
          const { libraryId, sourceId } = parseQualifiedRef(held.qualifiedRef);
          const { root } = writable(libraryId);
          // Another document of the same work may have brought its own since the list was read.
          if (bringsPdf && !lacksPdfIn()(held.qualifiedRef))
            throw refusal("rejected", "{reference} has a PDF already", {
              reference: held.qualifiedRef,
            });
          const ts = options.now().toISOString();
          const problem = bringsPdf
            ? await attachPromotedPdf({
                root,
                sourceId,
                bytes,
                retrievedFrom: record.document.source,
                ts,
              })
            : undefined;
          if (problem !== undefined)
            throw refusal("rejected", "The PDF could not be added: {problem}", { problem });
          recordInboxPromotion(workspace, id, {
            libraryId,
            sourceId,
            importId: LibraryCatalog.open(root).source(sourceId)?.provenance.importId ?? "",
            by: person,
            ts,
          });
          options.changed(libraryId);
        });
      },

      /** One reference a person adds, through the same documents and admission as an import. */
      async referenceAdd(
        params: Methods["library.reference.add"]["params"],
      ): Promise<Methods["library.reference.add"]["result"]> {
        writable(params.libraryId);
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
        const { documentIds } = recordInboxDocuments(
          workspace,
          [
            {
              format: "csl-json",
              source: ADDED_BY_HAND,
              libraryId: params.libraryId,
              adapterVersion: ADDED_BY_HAND,
              // Two references added one after the other with the same words are two acts.
              payloadHash: contentHash(`${raw}\n${randomUUID()}`),
              entry: { position: 0, raw, rawHash: contentHash(raw), fields: checked, problems: [] },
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
    },
  };
}
export type LibraryInbox = ReturnType<typeof createLibraryInbox>;
