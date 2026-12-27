/**
 * Grounded retrieval over a library through the persisted index — ADR-0007, ADR-0018 decisions 8 to 11.
 *
 * `retrieveFromLibraryIndexed` is what the agent's tools call. It keeps one derived SQLite index per library
 * (`openRetrievalIndex`), brings it up to date incrementally (`syncRetrievalIndex`) and answers from it,
 * lexically or, when an embedding provider is available and the index holds vectors, vector-first.
 *
 * WHERE THE FILE LIVES: `<workspace>/.kinquiria/retrieval/<library id>-<first 12 hex of sha256(library root)>.sqlite`.
 * `.kinquiria/` is the project's derived-data area (discover, keywords and sessions already live there); it
 * is neither inside the ledger tree (assertLedgerTree walks the ledger, and a SQLite file with its journal
 * is not something to vouch for) nor in the library root, which holds only records and assets. A library
 * shared by two projects has one index per project: no cross-project lock and no write to a shared place. The
 * id is the library's `library.json` id (a readable name for a person looking in the folder) and the root hash
 * keeps two libraries with the same id apart. The file is never the truth: deleting it costs a rebuild (and the
 * embeddings, which are the expensive part: `embedLibraryIndex` fills them).
 *
 * CHEAP WHEN NOTHING CHANGED: `loadCatalogState` returns the same object until the watcher sees the library
 * change (ADR-0027), so a call whose catalogue is the object the index was last synced from does no sync at
 * all. After a change, only sources whose stored text asset differs are extracted again; the rest are given to
 * the sync as a key-only stub whose signature equals the stored one, so they are skipped without a read.
 *
 * CONCURRENCY: calls on one file are serialised by an in-process lock; across processes SQLite's busy
 * timeout (5 s, set by `openRetrievalIndex`) waits for the other writer.
 *
 * A missing, unavailable or failing embedding provider is not an error: the answer is lexical and `degraded`
 * says why. An index holds the whole library; `sourceIds` only scopes the query.
 */

import { createHash } from "node:crypto";
import { existsSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import { layoutRelative } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import {
  ASSET_MEDIA_TYPE,
  type CitedWork,
  citedAbout,
  DEFAULT_PASSAGES,
  type DegradedNote,
  type EmbeddingProvider,
  type EmbedOptions,
  type EmbedReport,
  embedMissing,
  extractTextWithAsync,
  type IndexedHit,
  type IndexInput,
  type IndexRetrievalResult,
  LibraryCatalog,
  languageCounts,
  loadCatalogState,
  newerExtractorId,
  openRetrievalIndex,
  type PersistedRetrievalIndex,
  type ReadRequest,
  type ReadResult,
  type RetractionMark,
  readAsset,
  readFromIndex,
  readLibraryManifest,
  rebuildRetrievalIndex,
  retractionMark,
  retractionStandings,
  retrieveFromIndex,
  SEARCHED,
  syncRetrievalIndex,
  type VectorStatus,
  vectorStatus,
} from "@kinquiria/library";
import { registerPdfExtractor } from "./acquire-tools.js";
import { appDataHome } from "./app-folders.js";
import { DEFAULT_EMBEDDING_MODEL, embeddingModel } from "./embedding-models.js";
import {
  type EmbedderAvailability,
  installedEmbeddingModel,
  type TransformersEmbedder,
} from "./embedding-provider.js";
import { createThreadedEmbedder } from "./embedding-thread.js";
import { assertLedgerTree, workspacePath } from "./pdf.js";

export const RETRIEVAL_DIRECTORY = layoutRelative("retrieval");
/** Overrides where the embedding model is (`<dir>/<model id>/...`); unset: `<app home>/models/embeddings` if it exists, else lexical retrieval. */
export const EMBEDDINGS_DIR_ENV = "KINQUIRIA_EMBEDDINGS_DIR";
/** Formulations of one question that are used; more are ignored. */
export const MAX_FORMULATIONS = 6;
const ABSTRACT_EXTRACTOR = "abstract@1";

export interface IndexedRetrieveRequest {
  readonly workspace: string;
  readonly libraryRoot: string;
  /** The question as asked. */
  readonly query: string;
  /** Other formulations of the same question (for example the question in another language the library holds), merged with `query`. */
  readonly queries?: readonly string[];
  readonly sourceIds?: readonly string[];
  /** Only sources in these languages (ISO 639-1; `und` is undetermined), as listed in a previous answer's `libraryLanguages`. */
  readonly languages?: readonly string[];
  readonly limit?: number;
  /** `all`: the lexical query is the AND of a formulation's terms (vector-only hits lacking terms are dropped). Default `any`. */
  readonly match?: "any" | "all";
  /** Also what the library cites about the question. Without it, `cited` comes only when nothing firm was found. */
  readonly cited?: boolean;
}

/** A provider that can say whether it can run now (`createTransformersEmbedder` does); one that cannot is taken as available. */
export interface AvailableProvider extends EmbeddingProvider {
  availability?(): Promise<EmbedderAvailability>;
}

export interface RetrievalServiceOptions {
  /** `null`: lexical only. Default: the provider configured by `EMBEDDINGS_DIR_ENV`, if any. */
  readonly provider?: AvailableProvider | null;
  /** Test seam: where the index file lives. */
  readonly indexPath?: string;
  /** `false`: never try sqlite-vec. */
  readonly sqliteVec?: boolean;
}

/** Where the app keeps the embedding model, under its home: `<home>/models/embeddings/<model id>/...`. */
export const APP_EMBEDDINGS_SUBDIRECTORY = join("models", "embeddings");

export interface EmbeddingsLocation {
  /** The directory to read the model from; absent when neither place has it. */
  readonly dir?: string;
  /** Every place that was looked at, in order, for the degraded note. */
  readonly looked: readonly string[];
}

/**
 * `KINQUIRIA_EMBEDDINGS_DIR`, else `<app home>/models/embeddings` when it exists. It never creates a
 * directory and never downloads: `scripts/provision-embeddings.mjs --allow-download` is the only way a model arrives.
 */
export function resolveEmbeddingsDirectory(
  env: NodeJS.ProcessEnv = process.env,
): EmbeddingsLocation {
  const explicit = env[EMBEDDINGS_DIR_ENV];
  const appDir = join(appDataHome(env), APP_EMBEDDINGS_SUBDIRECTORY);
  const looked: string[] = [];
  if (explicit !== undefined && explicit !== "") {
    looked.push(`${EMBEDDINGS_DIR_ENV}=${explicit}`);
    return { dir: explicit, looked };
  }
  looked.push(`${EMBEDDINGS_DIR_ENV} (unset)`);
  if (existsSync(appDir)) return { dir: appDir, looked: [...looked, appDir] };
  looked.push(`${appDir} (absent)`);
  return { looked };
}

const configured = new Map<string, TransformersEmbedder>();
/**
 * The embedder the retrieval tools use for a model directory, shared so one process loads the model once. It is asked for at
 * each search: the person can install a better model while the application is open.
 */
export function configuredEmbedder(location: EmbeddingsLocation): TransformersEmbedder | undefined {
  const cacheDir = location.dir;
  if (cacheDir === undefined) return undefined;
  const model = installedEmbeddingModel(cacheDir);
  const key = `${cacheDir}\n${model}`;
  let embedder = configured.get(key);
  if (embedder === undefined) {
    embedder = createThreadedEmbedder({ cacheDir, model });
    configured.set(key, embedder);
  }
  return embedder;
}

/** The path of the index of one library, inside the workspace's derived-data area. */
export function retrievalIndexPath(workspace: string, libraryRoot: string): string {
  const root = realpathSync(workspacePath(workspace, libraryRoot));
  const id = (readLibraryManifest(root)?.id ?? "library").replace(/[^a-z0-9-]/gi, "_");
  const hash = createHash("sha256").update(root).digest("hex").slice(0, 12);
  return workspacePath(workspace, `${RETRIEVAL_DIRECTORY}/${id}-${hash}.sqlite`);
}

const locks = new Map<string, Promise<unknown>>();
/** One caller at a time per file in this process; a failure of one does not block the next. */
function exclusive<T>(path: string, run: () => Promise<T>): Promise<T> {
  const turn = (locks.get(path) ?? Promise.resolve()).then(run, run);
  const tail = turn.catch(() => undefined);
  locks.set(path, tail);
  tail.then(() => {
    if (locks.get(path) === tail) locks.delete(path);
  });
  return turn;
}

type Catalog = ReturnType<typeof loadCatalogState>;
/** The catalogue (by identity) each file was last synced from, with the counts that tell the file is still that one. */
const synced = new Map<string, { catalog: Catalog; sources: number; chunks: number }>();

function fingerprint(index: PersistedRetrievalIndex): { sources: number; chunks: number } {
  const db = index.database;
  const sources = (db.prepare("SELECT count(*) AS n FROM sources").get() as { n: number }).n;
  const chunks = (db.prepare("SELECT coalesce(max(id), 0) AS n FROM chunks").get() as { n: number })
    .n;
  return { sources, chunks };
}

type Extracted = NonNullable<IndexInput["extracted"]>;

/** The abstract as one block of text: what an abstract-only source is searched through. */
function abstractText(abstract: string): Extracted {
  const text = abstract.trim();
  return {
    status: "extracted",
    extractor: ABSTRACT_EXTRACTOR,
    text,
    textHash: contentHash(text),
    blocks: [{ kind: "abstract", section: "Abstract", text, start: 0, end: text.length }],
  };
}

/** A key-only stand-in for a source whose stored key is current: the sync skips it without reading anything. */
const stub = (textHash: string, extractor: string): Extracted => ({
  status: "extracted",
  extractor,
  text: "",
  textHash,
  blocks: [],
});

interface StoredSource {
  source_id: string;
  text_asset: string;
  extractor: string;
  abstract_only: number;
  made_from: string;
}

/**
 * One source: the newest version whose derived text/plain asset can be reproduced from its original, else the newest
 * abstract, else nothing. A text that an older reader stored is read again from its original with today's: nothing is
 * written in the library, and what the older one gave stays there for the records that quote it. `known` is what an index already holds of it: that text is not read again. The PDF extractor
 * must be registered.
 */
async function sourceInput(
  root: string,
  state: Catalog["state"],
  sourceId: string,
  itsVersions: Catalog["state"]["versions"],
  known?: StoredSource,
): Promise<IndexInput | undefined> {
  const versions = [...itsVersions].sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  for (const version of versions) {
    // A version may also hold an intermediate (GROBID's TEI is derived from a PDF kept in an older
    // version): the text asset is the derived text/plain, its original is found anywhere.
    const text = state.assets.find(
      (asset) =>
        asset.sourceVersionId === version.id &&
        asset.mediaType === ASSET_MEDIA_TYPE.text &&
        asset.derivedFrom !== undefined,
    );
    const original = state.assets.find((asset) => asset.byteHash === text?.derivedFrom);
    if (text === undefined || original === undefined) continue;
    const newer = newerExtractorId(text.extractor);
    const madeFrom = `${text.byteHash} ${newer ?? text.extractor ?? ""}`;
    if (known !== undefined && known.abstract_only === 0 && known.made_from === madeFrom)
      return { sourceId, extracted: stub(known.text_asset, known.extractor), madeFrom };
    const bytes = readAsset(root, original.byteHash);
    if (newer !== undefined) {
      const again = await extractTextWithAsync(newer, original.mediaType, bytes);
      if (again.status === "extracted" && again.text.trim() !== "")
        return { sourceId, extracted: again, madeFrom };
    }
    const extracted = await extractTextWithAsync(text.extractor, original.mediaType, bytes);
    // The stored text asset is what hits point into; it is reproduced by the extractor it names, and one that no longer reproduces it is not used.
    if (extracted.status !== "extracted" || extracted.textHash !== text.byteHash) continue;
    return { sourceId, extracted, madeFrom };
  }
  const abstract = versions.find((v) => (v.abstract ?? "").trim() !== "")?.abstract;
  if (abstract === undefined) return undefined;
  const extracted = abstractText(abstract);
  return {
    sourceId,
    abstractOnly: true,
    extracted:
      known?.abstract_only === 1 && known.text_asset === extracted.textHash
        ? stub(known.text_asset, known.extractor)
        : extracted,
  };
}

export interface SourceText {
  readonly text: string;
  readonly textHash: string;
  readonly abstractOnly: boolean;
  /** An older reader made it, and today's could not: words of the page may be written otherwise in it. */
  readonly older: boolean;
}
/** The texts of some sources as the application reads them, by id; one that has none is absent. */
export async function sourceTexts(
  root: string,
  sourceIds: readonly string[],
  options: { readonly abstracts?: boolean } = {},
): Promise<Map<string, SourceText>> {
  const { state } = loadCatalogState(root);
  const found = new Map<string, SourceText>();
  const restore = registerPdfExtractor();
  try {
    for (const sourceId of new Set(sourceIds)) {
      const versions = state.versions.filter((version) => version.sourceId === sourceId);
      // Without its assets a source has only its abstract.
      const seen = options.abstracts ? { ...state, assets: [] } : state;
      const input = await sourceInput(root, seen, sourceId, versions);
      if (input?.extracted !== undefined)
        found.set(sourceId, {
          text: input.extracted.text,
          textHash: input.extracted.textHash,
          abstractOnly: input.abstractOnly === true,
          older: newerExtractorId(input.extracted.extractor) !== undefined,
        });
    }
  } finally {
    restore();
  }
  return found;
}

/** The inputs for the whole library, each source as {@link sourceInput} reads it. */
async function libraryInputs(
  root: string,
  state: Catalog["state"],
  index: PersistedRetrievalIndex | undefined,
): Promise<IndexInput[]> {
  // Without an index nothing is known, so every text is read in full (a rebuild starts from nothing).
  const stored = new Map(
    (index === undefined
      ? []
      : (index.database
          .prepare("SELECT source_id, text_asset, extractor, abstract_only, made_from FROM sources")
          .all() as unknown as StoredSource[])
    ).map((row) => [row.source_id, row]),
  );
  const restore = registerPdfExtractor();
  try {
    const inputs: IndexInput[] = [];
    const versionsBySource = new Map<string, typeof state.versions>();
    for (const version of state.versions)
      versionsBySource.set(version.sourceId, [
        ...(versionsBySource.get(version.sourceId) ?? []),
        version,
      ]);
    for (const source of state.sources)
      inputs.push({
        ...((await sourceInput(
          root,
          state,
          source.id,
          versionsBySource.get(source.id) ?? [],
          stored.get(source.id),
        )) ?? { sourceId: source.id }),
        title: source.title,
      });
    return inputs;
  } finally {
    restore();
  }
}

/** Open the library's index and bring it up to date; the caller holds the lock and closes it. */
async function openCurrent(
  options: RetrievalServiceOptions,
  path: string,
  root: string,
): Promise<PersistedRetrievalIndex> {
  const index = await openRetrievalIndex(path, {
    ...(options.sqliteVec === undefined ? {} : { sqliteVec: options.sqliteVec }),
  });
  try {
    const catalog = loadCatalogState(root);
    const last = synced.get(path);
    const now = fingerprint(index);
    if (
      last !== undefined &&
      last.catalog === catalog &&
      last.sources === now.sources &&
      last.chunks === now.chunks
    ) {
      return index;
    }
    syncRetrievalIndex(index, await libraryInputs(root, catalog.state, index));
    synced.set(path, { catalog, ...fingerprint(index) });
    return index;
  } catch (error) {
    index.close();
    throw error;
  }
}

function checkedRoot(request: { workspace: string; libraryRoot: string }): string {
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLedgerTree(request.workspace, root, { reading: true });
  if (!existsSync(join(root, "library"))) throw new Error("an existing library is required");
  return root;
}

export interface IndexedRetrievalResult extends IndexRetrievalResult {
  /** The model whose vectors took part, when they did. */
  readonly vectorModel?: string;
  /** The languages the library holds, most sources first (ISO 639-1; `und` is undetermined), also when nothing was found. */
  readonly libraryLanguages: { language: string; sources: number }[];
  /** Works that the sources of the library cite and that may have what it does not say. */
  readonly cited?: readonly CitedWork[];
}

/** The formulations of one question: as asked first, then the others, without blanks or repeats. */
export function formulationsOf(
  request: Pick<IndexedRetrieveRequest, "query" | "queries">,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const text of [request.query, ...(request.queries ?? [])]) {
    const trimmed = text.trim();
    if (trimmed === "" || seen.has(trimmed.toLowerCase())) continue;
    seen.add(trimmed.toLowerCase());
    out.push(trimmed);
  }
  return out.slice(0, MAX_FORMULATIONS);
}

export async function retrieveFromLibraryIndexed(
  request: IndexedRetrieveRequest,
  options: RetrievalServiceOptions = {},
): Promise<IndexedRetrievalResult> {
  if (request.query.trim() === "") throw new Error("query is required");
  const queries = formulationsOf(request);
  const root = checkedRoot(request);
  const path = options.indexPath ?? retrievalIndexPath(request.workspace, request.libraryRoot);

  // The provider: explicit, else configured; an unavailable one is a degraded note, never an error.
  const notes: DegradedNote[] = [];
  let provider: EmbeddingProvider | undefined;
  const location = options.provider === undefined ? resolveEmbeddingsDirectory() : undefined;
  const candidate =
    location === undefined ? (options.provider ?? undefined) : configuredEmbedder(location);
  if (candidate === undefined) {
    notes.push({
      reason:
        location === undefined
          ? "no vector index"
          : `no vector index: no embedding model found (looked at ${location.looked.join(", ")})`,
      sourceIds: [],
    });
  } else {
    const state: EmbedderAvailability = (await candidate.availability?.()) ?? { available: true };
    if (state.available) provider = candidate;
    else notes.push({ reason: `embedding unavailable: ${state.reason}`, sourceIds: [] });
  }

  const limit = Math.max(1, Math.min(request.limit ?? DEFAULT_PASSAGES, 100));
  return exclusive(path, async () => {
    const index = await openCurrent(options, path, root);
    try {
      const result = await retrieveFromIndex(index, {
        queries,
        limit,
        ...(request.match === undefined ? {} : { match: request.match }),
        ...(request.sourceIds === undefined ? {} : { sourceIds: request.sourceIds }),
        ...(request.languages === undefined ? {} : { languages: [...request.languages] }),
        ...(provider === undefined ? {} : { provider }),
      });
      const hits = result.hits;
      const status = result.status === "ok" && hits.length > 0 ? "ok" : "no_evidence";
      const cited =
        request.cited === true || hits.every(({ weak }) => weak) ? citedAbout(index, queries) : [];
      return {
        ...result,
        status,
        ...withStanding(root, status === "ok" ? hits : []),
        libraryLanguages: languageCounts(index),
        ...(cited.length === 0 ? {} : { cited }),
        degraded: [...result.degraded, ...notes],
        ...(provider !== undefined && result.vectorEngine !== "none"
          ? { vectorModel: provider.model }
          : {}),
      };
    } finally {
      index.close();
    }
  });
}

/** The text of one source of a library, page by page: what a person does after a search finds the right paper. */
/** What the library knows against a source, in words: who cites a passage of it has to say so. */
const STANDING: Readonly<Record<RetractionMark, string>> = {
  retracted:
    "This source was retracted: it is not support for a statement, and whoever names it says that it was retracted.",
  reported:
    "A retraction of this source was reported and the person has not decided about it: say so when you name it.",
  concern: "An expression of concern was published about this source: say so when you name it.",
};

function withStanding(root: string, hits: readonly IndexedHit[]): { hits: IndexedHit[] } {
  if (hits.length === 0) return { hits: [] };
  const standings = retractionStandings(LibraryCatalog.open(root).state);
  return {
    hits: hits.map((hit) => {
      const mark = retractionMark(standings.get(hit.sourceId));
      return mark === undefined ? hit : { ...hit, standing: STANDING[mark] };
    }),
  };
}

export async function readFromLibrary(
  request: { workspace: string; libraryRoot: string } & ReadRequest,
  options: RetrievalServiceOptions = {},
): Promise<ReadResult> {
  const root = checkedRoot(request);
  const path = options.indexPath ?? retrievalIndexPath(request.workspace, request.libraryRoot);
  return exclusive(path, async () => {
    const index = await openCurrent(options, path, root);
    try {
      const result = readFromIndex(index, request);
      return { ...result, ...withStanding(root, result.hits) };
    } finally {
      index.close();
    }
  });
}

export interface IndexedSourceText {
  readonly sourceId: string;
  /** As the index read it (ISO 639-1; `und` is undetermined). */
  readonly language: string;
  /**
   * Its parts in reading order: where each is in the stored text, the heading it is under and what it is. The first part
   * under a heading begins with the heading and an empty line, as the stored text does.
   */
  readonly parts: readonly {
    readonly start: number;
    readonly finish: number;
    readonly section: string;
    readonly kind: string;
    readonly text: string;
  }[];
}

/**
 * The full texts of a library as its index holds them, each whole and in reading order, read in one opening of the file:
 * what counting over many texts needs, where `readFromLibrary` gives some pages of one. A source with only an abstract
 * has no full text and is left out. Nothing leaves the computer.
 */
export async function fullTextsFromLibrary(
  request: { workspace: string; libraryRoot: string; sourceIds?: readonly string[] },
  options: RetrievalServiceOptions = {},
): Promise<IndexedSourceText[]> {
  const root = checkedRoot(request);
  const path = options.indexPath ?? retrievalIndexPath(request.workspace, request.libraryRoot);
  const wanted = request.sourceIds === undefined ? undefined : new Set(request.sourceIds);
  return exclusive(path, async () => {
    const index = await openCurrent(options, path, root);
    try {
      const sources = (
        index.database
          .prepare(
            "SELECT source_id, language FROM sources WHERE abstract_only = 0 ORDER BY source_id",
          )
          .all() as { source_id: string; language: string }[]
      ).filter(({ source_id }) => wanted === undefined || wanted.has(source_id));
      const read = index.database.prepare(
        `SELECT c.start, c.finish, c.section, c.kind, t.text AS text
         FROM chunks c JOIN chunk_text t ON t.rowid = c.id WHERE c.source_id = ? ORDER BY c.start`,
      );
      return sources.map(({ source_id, language }) => ({
        sourceId: source_id,
        language,
        parts: (read.all(source_id) as unknown as IndexedSourceText["parts"]).map(
          ({ start, finish, section, kind, text }) => ({ start, finish, section, kind, text }),
        ),
      }));
    } finally {
      index.close();
    }
  });
}

/**
 * Bring the library's index up to date and embed the chunks that lack a vector (resumable, cancellable): the
 * expensive step, run by a person's action or a background job, never by a retrieval call.
 */
export async function embedLibraryIndex(
  request: { workspace: string; libraryRoot: string },
  provider: EmbeddingProvider,
  options: RetrievalServiceOptions & EmbedOptions = {},
): Promise<EmbedReport> {
  const root = checkedRoot(request);
  const path = options.indexPath ?? retrievalIndexPath(request.workspace, request.libraryRoot);
  // The sync holds the lock; the embedding does not, so retrieval calls are not stalled for minutes. It writes
  // one short transaction per batch and SQLite's busy timeout serialises it with the others.
  await exclusive(path, async () => (await openCurrent(options, path, root)).close());
  const index = await openRetrievalIndex(path, {
    ...(options.sqliteVec === undefined ? {} : { sqliteVec: options.sqliteVec }),
  });
  try {
    return await embedMissing(index, provider, options);
  } finally {
    index.close();
  }
}

export interface LibraryIndexStatus {
  /** `not_built`: no index file yet (the first retrieval or embedding builds it). */
  readonly state: "not_built" | "built";
  /** When the file was last written, ISO 8601. */
  readonly builtAt?: string;
  readonly sizeBytes: number;
  /** Sources in the library catalogue. */
  readonly sources: number;
  readonly fullText: number;
  readonly abstractOnly: number;
  /** Sources of the catalogue with nothing in the index: those without any text, and `outOfDate`. */
  readonly notIndexed: number;
  /** Sources that have a text or an abstract and are not in the index: the next retrieval or a rebuild adds them. */
  readonly outOfDate: number;
  readonly chunks: number;
  readonly backend: "lexical" | "hybrid";
  /** The languages of the indexed sources, most sources first; empty until the index is built. */
  readonly languages: readonly { readonly language: string; readonly sources: number }[];
  /** The vectors held for the provider's model (default: the default embedding model); `none` when not built. */
  readonly vectors: {
    readonly model: string;
    readonly state: VectorStatus["state"];
    readonly embedded: number;
  };
}

/**
 * The languages of the indexed sources of a library, most sources first (ISO 639-1; `und` is undetermined).
 * Empty when the library has no index yet. Read without syncing, so it is cheap enough for every turn.
 */
export async function libraryLanguages(
  request: { workspace: string; libraryRoot: string },
  options: RetrievalServiceOptions = {},
): Promise<readonly { language: string; sources: number }[]> {
  checkedRoot(request);
  const path = retrievalIndexPath(request.workspace, request.libraryRoot);
  if (!existsSync(path)) return [];
  return exclusive(path, async () => {
    const index = await openRetrievalIndex(path, {
      ...(options.sqliteVec === undefined ? {} : { sqliteVec: options.sqliteVec }),
    });
    try {
      return languageCounts(index);
    } finally {
      index.close();
    }
  });
}

/**
 * What the library's index holds, read without syncing it: coverage is the catalogue against the file, so a
 * source added after the last sync shows as not indexed until the next retrieval or a rebuild.
 */
export async function libraryIndexStatus(
  request: { workspace: string; libraryRoot: string },
  options: RetrievalServiceOptions = {},
): Promise<LibraryIndexStatus> {
  const root = checkedRoot(request);
  const path = options.indexPath ?? retrievalIndexPath(request.workspace, request.libraryRoot);
  const { state } = loadCatalogState(root);
  const total = state.sources.length;
  const versionsWithText = new Set(
    state.assets
      .filter(
        (asset) => asset.mediaType === ASSET_MEDIA_TYPE.text && asset.derivedFrom !== undefined,
      )
      .map((asset) => asset.sourceVersionId),
  );
  const readable = new Set<string>(
    state.versions
      .filter(({ id, abstract }) => versionsWithText.has(id) || (abstract ?? "").trim() !== "")
      .map(({ sourceId }) => sourceId),
  );
  const model = options.provider?.model ?? DEFAULT_EMBEDDING_MODEL;
  const dimension = options.provider?.dimension ?? embeddingModel(model).dimension;
  if (!existsSync(path)) {
    return {
      vectors: { model, state: "none", embedded: 0 },
      state: "not_built",
      sizeBytes: 0,
      sources: total,
      fullText: 0,
      abstractOnly: 0,
      notIndexed: total,
      outOfDate: readable.size,
      chunks: 0,
      backend: "lexical",
      languages: [],
    };
  }
  const file = statSync(path);
  return exclusive(path, async () => {
    const index = await openRetrievalIndex(path, {
      ...(options.sqliteVec === undefined ? {} : { sqliteVec: options.sqliteVec }),
    });
    try {
      const db = index.database;
      const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
      const indexed = (flag: 0 | 1) =>
        count(
          `SELECT count(*) AS n FROM sources s WHERE s.abstract_only = ${flag} AND EXISTS (SELECT 1 FROM chunks c WHERE c.source_id = s.source_id)`,
        );
      for (const row of db.prepare("SELECT source_id FROM sources").all() as {
        source_id: string;
      }[])
        readable.delete(row.source_id);
      const vectors = vectorStatus(index, model, dimension);
      const fullText = indexed(0);
      const abstractOnly = indexed(1);
      return {
        state: "built" as const,
        builtAt: file.mtime.toISOString(),
        sizeBytes: file.size,
        sources: total,
        fullText,
        abstractOnly,
        notIndexed: Math.max(0, total - fullText - abstractOnly),
        outOfDate: readable.size,
        chunks: count(`SELECT count(*) AS n FROM chunks c WHERE ${SEARCHED}`),
        backend:
          count("SELECT count(*) AS n FROM vectors") > 0
            ? ("hybrid" as const)
            : ("lexical" as const),
        languages: languageCounts(index),
        vectors: { model, state: vectors.state, embedded: vectors.embedded },
      };
    } finally {
      index.close();
    }
  });
}

/** Delete the library's index and build it again from the catalogue; vectors go with it and `embedLibraryIndex` refills them. */
export async function rebuildLibraryIndex(
  request: { workspace: string; libraryRoot: string },
  options: RetrievalServiceOptions = {},
): Promise<{ sources: number }> {
  const root = checkedRoot(request);
  const path = options.indexPath ?? retrievalIndexPath(request.workspace, request.libraryRoot);
  return exclusive(path, async () => {
    const index = await openRetrievalIndex(path, {
      ...(options.sqliteVec === undefined ? {} : { sqliteVec: options.sqliteVec }),
    });
    try {
      const catalog = loadCatalogState(root);
      const report = await rebuildRetrievalIndex(
        index,
        await libraryInputs(root, catalog.state, undefined),
      );
      synced.set(path, { catalog, ...fingerprint(index) });
      return { sources: report.added.length + report.replaced.length };
    } finally {
      index.close();
    }
  });
}

/**
 * The text asset hash the library's index holds for each of `sourceIds` now, brought up to date first (ADR-0029
 * decision 10): a citation whose recorded hash differs, or whose source is gone, is stale. A source with
 * nothing indexed is absent from the map.
 */
export async function currentTextAssets(
  request: { workspace: string; libraryRoot: string; sourceIds: readonly string[] },
  options: RetrievalServiceOptions = {},
): Promise<Map<string, string>> {
  const root = checkedRoot(request);
  const path = options.indexPath ?? retrievalIndexPath(request.workspace, request.libraryRoot);
  const wanted = new Set(request.sourceIds);
  return exclusive(path, async () => {
    const index = await openCurrent(options, path, root);
    try {
      const rows = index.database.prepare("SELECT source_id, text_asset FROM sources").all() as {
        source_id: string;
        text_asset: string;
      }[];
      return new Map(
        rows
          .filter((row) => wanted.has(row.source_id))
          .map((row) => [row.source_id, row.text_asset]),
      );
    } finally {
      index.close();
    }
  });
}

/**
 * Whether a text of a source still has these words, however its lines are broken: the one that is searched now, or the one
 * that an older reader stored from a PDF that the library still holds, where an older answer took its words.
 */
export async function sourceTextHolds(
  request: { workspace: string; libraryRoot: string; sourceId: string; text: string },
  options: RetrievalServiceOptions = {},
): Promise<boolean> {
  const root = checkedRoot(request);
  const path = options.indexPath ?? retrievalIndexPath(request.workspace, request.libraryRoot);
  const plain = (value: string) => value.replace(/\s+/g, " ").trim();
  return exclusive(path, async () => {
    const index = await openCurrent(options, path, root);
    try {
      const rows = index.database
        .prepare(
          `SELECT t.text AS text FROM chunks c JOIN chunk_text t ON t.rowid = c.id
           WHERE c.source_id = ? ORDER BY c.start`,
        )
        .all(request.sourceId) as { text: string }[];
      if (plain(rows.map((row) => row.text).join(" ")).includes(plain(request.text))) return true;
      const { state } = loadCatalogState(root);
      const versions = new Set(
        state.versions.filter((v) => v.sourceId === request.sourceId).map(({ id }) => id),
      );
      // Of the newest text only: a PDF that was replaced no longer speaks for the source.
      const stored = state.assets.findLast(
        (asset) =>
          versions.has(asset.sourceVersionId) &&
          asset.mediaType === ASSET_MEDIA_TYPE.text &&
          asset.derivedFrom !== undefined,
      );
      const restore = registerPdfExtractor();
      try {
        return (
          stored !== undefined &&
          newerExtractorId(stored.extractor) !== undefined &&
          plain(readAsset(root, stored.byteHash).toString("utf8")).includes(plain(request.text))
        );
      } finally {
        restore();
      }
    } finally {
      index.close();
    }
  });
}
