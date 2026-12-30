import { layoutPath } from "@kinquiria/core";
import {
  type AcrossHit,
  type KeywordAssertion,
  listConcepts,
  listKeywordAssertions,
  recordManualKeyword,
  retrieveFromLibraryIndexed,
  searchAcrossLibraries,
} from "@kinquiria/harness";
import { joinsInForce } from "@kinquiria/ledger";
import {
  ASSET_MEDIA_TYPE,
  dashboard,
  dashboardNetwork,
  dashboardWorks,
  describeSource,
  enrichmentOf,
  guardedSourceStore,
  isProviderPage,
  LibraryCatalog,
  MemorySourceStore,
  originalAsset,
  overlayTypedIdentifications,
  parseQualifiedRef,
  plainText,
  qualifyRef,
  recordSourceEdit,
  retractionMark,
  SOURCE_EDIT_FIELDS,
  type SourceEditField,
  type SourceFilter,
  type SourceRecord,
  type SourceView,
  selectDashboard,
  snippet,
  sourceEditHistory,
  sourceFieldsInForce,
  sourceView,
  sourceViews,
  type TypedByPerson,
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
import { noNetworkGrant } from "./doi-lookup.js";
import { doiMatchOf } from "./doi-matching.js";
import { domainAsync, InvalidParams, refusal } from "./errors.js";
import {
  alreadyBelongs,
  IDENTIFIER_SCHEMES,
  type IdentifierScheme,
  type LibraryServiceOptions,
  type Opened,
  refused,
  usable,
  validateInboxEdits,
} from "./library-common.js";
import { keywordsToAdd, planChanges, typedOfReference } from "./library-edit.js";
import {
  attachExistingKeyword,
  type KeywordRow,
  withLibraryManualKeywords,
} from "./library-keywords.js";
import { narrow, ordered, retractionOf, rowFacts, themeRefs } from "./library-rows.js";
import type { LibraryShelves } from "./library-shelves.js";
import type { Methods } from "./methods.js";
import { findReference, readSought, sameTitle } from "./reference-find.js";

const MAX_PAGE = 500;

const FILE_KIND: Readonly<Record<string, "PDF" | "XML" | "HTML">> = {
  [ASSET_MEDIA_TYPE.pdf]: "PDF",
  [ASSET_MEDIA_TYPE.jats]: "XML",
  [ASSET_MEDIA_TYPE.elsevierXml]: "XML",
  [ASSET_MEDIA_TYPE.tei]: "XML",
  [ASSET_MEDIA_TYPE.html]: "HTML",
};

/** The files a person attached or the library acquired for a source, newest first, once each. */
export function filesOf(catalog: LibraryCatalog, sourceId: string) {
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

const unknownLibrary = (libraryId: string): never => {
  throw refusal("not_found", "unknown library: {libraryId}", { libraryId });
};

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

/** The references of the libraries: read, searched, counted and edited. */
export function createLibrarySources(options: LibraryServiceOptions, shelves: LibraryShelves) {
  const { editable, find, identifierHolder, name, open, openPath, pathState, person, workspace } =
    shelves;
  /** Where the stored citation keys of this project live (M1 of Phase M; see citation-keys.ts for why they are stored). */
  const keyStore = citationKeyStore(layoutPath(workspace, "citationKeys"));

  /** The keys as they were last told, good while the libraries and the file that keeps the keys are the same. */
  let told:
    | { catalogs: readonly LibraryCatalog[]; ids: string; file: string; keys: KeyMap }
    | undefined;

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

  /** The references of a library as they are shown: the titles that a person typed are laid over the ones read. */
  const shownViews = ({
    catalog,
    location,
  }: {
    catalog: LibraryCatalog;
    location: { id: string; root: string };
  }) => {
    const views = sourceViews(catalog, location.id);
    // A person's edit of the accepted reference is later than a typed identification and wins.
    return overlayTypedIdentifications(location.root, views).map((shown, index) => {
      const edited = typedOfReference(
        catalog.state.sourceEdits,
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
    methods: {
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
      /** The keywords of each reference: the ones declared, and then the ones a person added. */
      keywords(): ReadonlyMap<string, readonly string[]> {
        return new Map(
          openPath().flatMap(({ location, catalog }) => {
            const manual = manualKeywordsOf(location.root);
            return sourceViews(catalog, location.id).map(
              (view) =>
                [
                  view.qualifiedRef,
                  withManualKeywords(view.keywords, manual.get(view.qualifiedRef) ?? []),
                ] as const,
            );
          }),
        );
      },
      /** Every reference of one library with the keywords it declares, for what is counted over all of them. */
      keywordRows(libraryId: string): readonly KeywordRow[] {
        const opened = open(find(libraryId));
        return opened === undefined
          ? []
          : shownViews(opened).map(({ qualifiedRef, title, year, firstAuthor, keywords }) => ({
              qualifiedRef,
              title,
              ...(year === undefined ? {} : { year }),
              ...(firstAuthor === undefined ? {} : { firstAuthor }),
              keywords,
            }));
      },
      /** `claims`: how many claims rest on each reference, by qualified ref, when the caller read the ledgers. */
      sources(
        params: Methods["library.sources"]["params"],
        claims: ReadonlyMap<string, number> = new Map(),
        /** The references marked as `params.reading` asks. */
        reading?: ReadonlySet<string>,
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
        const all = libraries.flatMap(shownViews);
        const store = guardedSourceStore(
          new MemorySourceStore(
            ordered(
              narrow(all, params, {
                facts,
                claims,
                terms,
                theme,
                reading,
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
        const toHit = (hit: AcrossHit) => {
          // A person sees the part of the passage that has their words, and it is what is opened.
          const shown = snippet(hit.text, params.query);
          const from = hit.block.start + shown.start;
          return {
            sourceId: hit.sourceId,
            libraryId: hit.libraryId,
            qualifiedRef: hit.qualifiedRef,
            textAssetId: hit.textAssetId,
            extractor: hit.extractor,
            locator: {
              ...hit.locator,
              selectors: hit.locator.selectors.map((one) =>
                one.type === "FragmentSelector"
                  ? { ...one, value: `char=${from},${from + shown.text.length}` }
                  : one,
              ),
            },
            text: shown.text,
            block: { start: hit.block.start, end: hit.block.end },
            section: hit.section,
            kind: hit.kind,
            score: hit.score,
            matchedTerms: hit.matchedTerms,
            queryTerms: hit.queryTerms,
            signals: [...hit.signals],
            ...(hit.degraded === undefined ? {} : { degraded: hit.degraded }),
          };
        };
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
    },
  };
}
export type LibrarySources = ReturnType<typeof createLibrarySources>;
