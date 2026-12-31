/**
 * The library's query port — ADR-0027. Callers ask questions about sources in a closed subset of
 * the MongoDB query document, over one flat row model (the source view). The engine behind the
 * port is an adapter: `MemorySourceStore` evaluates over the catalog today; a derived SQLite index
 * can replace it later if it passes the same conformance suite. The port only reads.
 */

import type { LibraryCatalog } from "./catalog.js";
import { qualifyRef } from "./libraries.js";
import { ASSET_MEDIA_TYPE, type AssetRecord, type SourceRecord } from "./records.js";
import { type RetractionStanding, retractionStandings } from "./retractions.js";

/** The fields a query may name, with their types. Nothing else is queryable. */
export const SOURCE_FIELDS = Object.freeze({
  qualifiedRef: "string",
  libraryId: "string",
  sourceId: "string",
  title: "string",
  authors: "string[]",
  firstAuthor: "string",
  year: "number",
  venue: "string",
  doi: "string",
  workKind: "string",
  keywords: "string[]",
  hasPdf: "boolean",
  searchable: "string",
  openAccess: "boolean",
  retracted: "boolean",
  citations: "number",
  importedAt: "string",
  importedFrom: "string",
} as const);
export type SourceField = keyof typeof SOURCE_FIELDS;
type FieldType = (typeof SOURCE_FIELDS)[SourceField];

export interface SourceView {
  readonly qualifiedRef: string;
  readonly libraryId: string;
  readonly sourceId: string;
  readonly title: string;
  readonly authors: readonly string[];
  readonly firstAuthor?: string;
  readonly year?: number;
  readonly venue?: string;
  readonly doi?: string;
  readonly workKind?: string;
  readonly keywords: readonly string[];
  readonly hasPdf: boolean;
  readonly searchable: "full_text" | "abstract_only" | "not_indexed";
  readonly openAccess?: boolean;
  readonly retracted?: boolean;
  readonly citations?: number;
  readonly importedAt?: string;
  /** The file the source was first imported from, as the person named it. */
  readonly importedFrom?: string;
}

export type SourceFilter = Readonly<Record<string, unknown>>;

export interface SourceQuery {
  readonly where?: SourceFilter;
  readonly sort?: readonly { readonly field: SourceField; readonly order?: "asc" | "desc" }[];
  readonly limit?: number;
  readonly offset?: number;
  readonly fields?: readonly SourceField[];
  readonly groupBy?: SourceField;
}

export interface SourceQueryResult {
  /** Sources matching `where`, before paging. */
  readonly total: number;
  readonly rows?: readonly Partial<SourceView>[];
  /** With groupBy: one entry per value, most frequent first; an array field counts each element. */
  readonly groups?: readonly {
    readonly value: string | number | boolean | null;
    readonly count: number;
  }[];
}

/** The port. Engines implement it; callers depend only on it. */
export interface SourceStore {
  query(query: SourceQuery): SourceQueryResult;
}

export const SOURCE_QUERY_LIMITS = Object.freeze({
  defaultLimit: 20,
  maxLimit: 200,
  maxGroups: 100,
  maxDepth: 8,
  maxClauses: 64,
});

const OPERATORS: Readonly<Record<FieldType, readonly string[]>> = {
  string: [
    "$eq",
    "$ne",
    "$in",
    "$nin",
    "$gt",
    "$gte",
    "$lt",
    "$lte",
    "$exists",
    "$contains",
    "$not",
  ],
  number: ["$eq", "$ne", "$in", "$nin", "$gt", "$gte", "$lt", "$lte", "$exists", "$not"],
  boolean: ["$eq", "$ne", "$in", "$exists", "$not"],
  "string[]": ["$eq", "$ne", "$in", "$nin", "$exists", "$contains", "$not"],
};
const LOGICAL = ["$and", "$or", "$nor"];

export class SourceQueryError extends Error {
  constructor(message: string) {
    super(
      `${message}. Fields: ${Object.keys(SOURCE_FIELDS).join(", ")}. Operators: ${[...LOGICAL, ...OPERATORS.string].join(", ")}.`,
    );
    this.name = "SourceQueryError";
  }
}

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function scalarOk(type: FieldType, value: unknown): boolean {
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  if (type === "boolean") return typeof value === "boolean";
  return typeof value === "string";
}

/** Throws a SourceQueryError naming what to fix; returns the query unchanged when it is valid. */
export function validateSourceQuery(query: unknown): SourceQuery {
  if (!object(query)) throw new SourceQueryError("a query is an object");
  const known = ["where", "sort", "limit", "offset", "fields", "groupBy"];
  for (const key of Object.keys(query))
    if (!known.includes(key)) throw new SourceQueryError(`unknown query key ${key}`);
  let clauses = 0;
  const field = (name: unknown, where: string): FieldType => {
    if (typeof name !== "string" || !(name in SOURCE_FIELDS))
      throw new SourceQueryError(`unknown field ${String(name)} in ${where}`);
    return SOURCE_FIELDS[name as SourceField];
  };
  const condition = (name: string, type: FieldType, value: unknown, depth: number): void => {
    if (++clauses > SOURCE_QUERY_LIMITS.maxClauses)
      throw new SourceQueryError("the query has too many clauses");
    const scalar = type === "string[]" ? "string" : type;
    if (!object(value)) {
      if (!scalarOk(scalar, value)) throw new SourceQueryError(`${name} expects a ${scalar}`);
      return;
    }
    if (Object.keys(value).length === 0) throw new SourceQueryError(`empty condition on ${name}`);
    for (const [op, operand] of Object.entries(value)) {
      if (!OPERATORS[type].includes(op))
        throw new SourceQueryError(`${op} does not apply to ${name} (${type})`);
      if (op === "$not") {
        if (!object(operand))
          throw new SourceQueryError(`$not on ${name} takes an operator document`);
        if (depth > SOURCE_QUERY_LIMITS.maxDepth)
          throw new SourceQueryError("the query is nested too deep");
        condition(name, type, operand, depth + 1);
      } else if (op === "$exists") {
        if (typeof operand !== "boolean")
          throw new SourceQueryError(`$exists on ${name} takes true or false`);
      } else if (op === "$in" || op === "$nin") {
        if (
          !Array.isArray(operand) ||
          operand.length === 0 ||
          operand.length > 100 ||
          !operand.every((x) => scalarOk(scalar, x))
        )
          throw new SourceQueryError(`${op} on ${name} takes a list of 1 to 100 ${scalar} values`);
      } else if (op === "$contains") {
        if (typeof operand !== "string" || operand.trim() === "")
          throw new SourceQueryError(`$contains on ${name} takes non-empty text`);
      } else if (!scalarOk(scalar, operand))
        throw new SourceQueryError(`${op} on ${name} expects a ${scalar}`);
    }
  };
  const filter = (where: unknown, depth: number): void => {
    if (!object(where)) throw new SourceQueryError("where is an object");
    if (depth > SOURCE_QUERY_LIMITS.maxDepth)
      throw new SourceQueryError("the query is nested too deep");
    for (const [key, value] of Object.entries(where)) {
      if (LOGICAL.includes(key)) {
        if (!Array.isArray(value) || value.length === 0)
          throw new SourceQueryError(`${key} takes a non-empty list of filters`);
        for (const part of value) filter(part, depth + 1);
      } else if (key.startsWith("$")) throw new SourceQueryError(`unknown operator ${key}`);
      else condition(key, field(key, "where"), value, depth + 1);
    }
  };
  if (query.where !== undefined) filter(query.where, 0);
  if (query.sort !== undefined) {
    if (!Array.isArray(query.sort) || query.sort.length > 4)
      throw new SourceQueryError("sort is a list of up to 4 { field, order }");
    for (const entry of query.sort) {
      if (!object(entry)) throw new SourceQueryError("sort entries are { field, order }");
      if (field(entry.field, "sort") === "string[]")
        throw new SourceQueryError(`sort takes a single-valued field, not ${String(entry.field)}`);
      if (entry.order !== undefined && entry.order !== "asc" && entry.order !== "desc")
        throw new SourceQueryError("sort order is asc or desc");
    }
  }
  for (const key of ["limit", "offset"] as const) {
    const n = query[key];
    if (n !== undefined && (!Number.isInteger(n) || (n as number) < (key === "limit" ? 1 : 0)))
      throw new SourceQueryError(
        `${key} is a ${key === "limit" ? "positive" : "non-negative"} integer`,
      );
  }
  if (query.fields !== undefined) {
    if (!Array.isArray(query.fields) || query.fields.length === 0)
      throw new SourceQueryError("fields is a non-empty list");
    for (const name of query.fields) field(name, "fields");
  }
  if (query.groupBy !== undefined) field(query.groupBy, "groupBy");
  return query as SourceQuery;
}

/**
 * The validating proxy every caller goes through: it checks the query, caps the page, and only
 * then hands it to the engine. Swapping the engine never changes what a caller may ask.
 */
export function guardedSourceStore(
  engine: SourceStore,
  caps: { readonly maxLimit?: number } = {},
): SourceStore {
  // The agent's context is the default budget; a caller with a paged screen may allow more.
  const maxLimit = caps.maxLimit ?? SOURCE_QUERY_LIMITS.maxLimit;
  return {
    query(query) {
      const valid = validateSourceQuery(query);
      const limit = Math.min(valid.limit ?? SOURCE_QUERY_LIMITS.defaultLimit, maxLimit);
      return engine.query({ ...valid, limit });
    },
  };
}

// ---- The in-memory engine -------------------------------------------------------------------

/** A text as it is compared: without its accents and its case. */
export const foldText = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

type Scalar = string | number | boolean;

function compare(a: Scalar, b: Scalar): number {
  if (typeof a === "string" && typeof b === "string") return a < b ? -1 : a > b ? 1 : 0;
  return Number(a) - Number(b);
}

function test(op: string, value: unknown, operand: unknown): boolean {
  const values: readonly Scalar[] = Array.isArray(value)
    ? value
    : value === undefined
      ? []
      : [value as Scalar];
  switch (op) {
    case "$eq":
      return values.some((v) => v === operand);
    case "$ne":
      return !values.some((v) => v === operand);
    case "$in":
      return values.some((v) => (operand as Scalar[]).includes(v));
    case "$nin":
      return !values.some((v) => (operand as Scalar[]).includes(v));
    case "$exists":
      return (value !== undefined) === operand;
    case "$contains":
      return values.some(
        (v) => typeof v === "string" && foldText(v).includes(foldText(operand as string)),
      );
    case "$gt":
      return values.some((v) => typeof v === typeof operand && compare(v, operand as Scalar) > 0);
    case "$gte":
      return values.some((v) => typeof v === typeof operand && compare(v, operand as Scalar) >= 0);
    case "$lt":
      return values.some((v) => typeof v === typeof operand && compare(v, operand as Scalar) < 0);
    case "$lte":
      return values.some((v) => typeof v === typeof operand && compare(v, operand as Scalar) <= 0);
    case "$not":
      return !matchesCondition(value, operand as Record<string, unknown>);
    default:
      return false;
  }
}

function matchesCondition(value: unknown, condition: unknown): boolean {
  if (!object(condition)) return test("$eq", value, condition);
  return Object.entries(condition).every(([op, operand]) => test(op, value, operand));
}

function matches(view: SourceView, where: SourceFilter | undefined): boolean {
  if (where === undefined) return true;
  return Object.entries(where).every(([key, value]) => {
    if (key === "$and") return (value as SourceFilter[]).every((part) => matches(view, part));
    if (key === "$or") return (value as SourceFilter[]).some((part) => matches(view, part));
    if (key === "$nor") return !(value as SourceFilter[]).some((part) => matches(view, part));
    return matchesCondition(view[key as SourceField], value);
  });
}

function pick(view: SourceView, fields: readonly SourceField[] | undefined): Partial<SourceView> {
  if (fields === undefined) return view;
  return Object.fromEntries(fields.filter((f) => view[f] !== undefined).map((f) => [f, view[f]]));
}

/** Evaluates queries over views held in memory. Expects a query already validated by the proxy. */
export class MemorySourceStore implements SourceStore {
  constructor(private readonly views: readonly SourceView[]) {}

  query(query: SourceQuery): SourceQueryResult {
    const hits = this.views.filter((view) => matches(view, query.where));
    if (query.groupBy !== undefined) {
      const counts = new Map<Scalar | null, number>();
      for (const view of hits) {
        const value = view[query.groupBy];
        const keys: (Scalar | null)[] = Array.isArray(value)
          ? value
          : [value === undefined ? null : (value as Scalar)];
        for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      const groups = [...counts]
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => b.count - a.count || String(a.value).localeCompare(String(b.value)))
        .slice(0, SOURCE_QUERY_LIMITS.maxGroups);
      return { total: hits.length, groups };
    }
    const sort = query.sort ?? [];
    const ordered =
      sort.length === 0
        ? hits
        : [...hits].sort((a, b) => {
            for (const { field, order } of sort) {
              const x = a[field];
              const y = b[field];
              if (x === y) continue;
              // A missing value sorts last whatever the order, so "newest first" never starts with gaps.
              if (x === undefined) return 1;
              if (y === undefined) return -1;
              const c = compare(x as Scalar, y as Scalar);
              if (c !== 0) return order === "desc" ? -c : c;
            }
            return 0;
          });
    const offset = query.offset ?? 0;
    const limit = query.limit ?? SOURCE_QUERY_LIMITS.defaultLimit;
    return {
      total: hits.length,
      rows: ordered.slice(offset, offset + limit).map((v) => pick(v, query.fields)),
    };
  }
}

// ---- The source view ------------------------------------------------------------------------

/** Project one source into the flat row model the port queries. */
export function sourceView(
  catalog: LibraryCatalog,
  libraryId: string,
  source: SourceRecord,
): SourceView {
  return projectSource(
    catalog,
    libraryId,
    source,
    assetsOf(catalog),
    retractionStandings(catalog.state),
  );
}

const viewCache = new WeakMap<object, Map<string, readonly SourceView[]>>();

/**
 * Project every source of a catalog into the flat row model the port queries. Computed once per
 * loaded state and library id: an unchanged library is not projected again.
 */
export function sourceViews(catalog: LibraryCatalog, libraryId: string): readonly SourceView[] {
  const byLibrary = viewCache.get(catalog.state) ?? new Map<string, readonly SourceView[]>();
  viewCache.set(catalog.state, byLibrary);
  const cached = byLibrary.get(libraryId);
  if (cached !== undefined) return cached;
  const assets = assetsOf(catalog);
  const standings = retractionStandings(catalog.state);
  const views = catalog.state.sources.map((source) =>
    projectSource(catalog, libraryId, source, assets, standings),
  );
  byLibrary.set(libraryId, views);
  return views;
}

function assetsOf(catalog: LibraryCatalog): Map<string, AssetRecord[]> {
  const byVersion = new Map<string, AssetRecord[]>();
  for (const asset of catalog.state.assets) {
    const list = byVersion.get(asset.sourceVersionId) ?? [];
    list.push(asset);
    byVersion.set(asset.sourceVersionId, list);
  }
  return byVersion;
}

/** The newest file-of-record of a source: the bytes a person would open, never derived text. */
export function originalAsset(catalog: LibraryCatalog, sourceId: string): AssetRecord | undefined {
  const versionIds = new Set(catalog.versionsOf(sourceId).map((v) => v.id));
  return [...catalog.state.assets]
    .filter((asset) => versionIds.has(asset.sourceVersionId))
    .reverse()
    .find((asset) => asset.derivedFrom === undefined && asset.mediaType !== ASSET_MEDIA_TYPE.text);
}

function projectSource(
  catalog: LibraryCatalog,
  libraryId: string,
  source: SourceRecord,
  assetsByVersion: ReadonlyMap<string, readonly AssetRecord[]>,
  standings: ReadonlyMap<string, RetractionStanding>,
): SourceView {
  const state = catalog.state;
  const provenance = catalog.provenance(source.id);
  const versions = catalog.versionsOf(source.id);
  const authorVersion = versions.find((v) =>
    provenance?.authorships.some((a) => a.versionId === v.id),
  );
  const authors = (provenance?.authorships ?? [])
    .filter((a) => a.versionId === authorVersion?.id)
    .sort((a, b) => a.position - b.position)
    .map((a) => a.displayName);
  const issued = versions.find((v) => v.issued !== undefined)?.issued;
  const year = issued === undefined ? undefined : /^\d{4}/.exec(issued)?.[0];
  const assets = versions.flatMap((v) => assetsByVersion.get(v.id) ?? []);
  const hasText = assets.some(
    (asset) =>
      asset.mediaType === ASSET_MEDIA_TYPE.text &&
      asset.derivedFrom !== undefined &&
      assets.some((original) => original.byteHash === asset.derivedFrom),
  );
  const abstract = versions.some((v) => v.abstract !== undefined);
  const original = [...assets]
    .reverse()
    .find((asset) => asset.derivedFrom === undefined && asset.mediaType !== ASSET_MEDIA_TYPE.text);
  const imported = state.imports.find((record) => record.id === original?.provenance.importId);
  const importedFrom = state.imports.find(
    (record) => record.id === source.provenance.importId,
  )?.inputName;
  const descriptors = state.descriptors.filter((d) => d.sourceId === source.id);
  const latest = <K extends "openAccess" | "retracted" | "citations">(key: K) =>
    [...descriptors]
      .sort((a, b) => a.asOf.localeCompare(b.asOf))
      .reverse()
      .find((d) => d.fields[key] !== undefined)?.fields[key];
  const labels = new Map(state.keywordLabels.map((x) => [x.id, x.label]));
  const doi = source.externalIds.find((id) => id.scheme === "doi")?.value;
  const venue = versions.find((v) => v.container !== undefined)?.container;
  const importedAt = original?.retrievedAt ?? imported?.admittedAt;
  const openAccess = latest("openAccess");
  // The person's word comes before what a source of records says; with neither, nobody asked.
  const standing = standings.get(source.id);
  const retracted =
    standing?.decision !== undefined && !standing.pending
      ? standing.decision.decision === "accepted"
      : (standing?.reported ?? latest("retracted"));
  const citations = latest("citations");
  return {
    qualifiedRef: qualifyRef(libraryId, source.id),
    libraryId,
    sourceId: source.id,
    title: source.title,
    authors,
    ...(authors[0] === undefined ? {} : { firstAuthor: authors[0] }),
    ...(year === undefined ? {} : { year: Number(year) }),
    ...(venue === undefined ? {} : { venue }),
    ...(doi === undefined ? {} : { doi }),
    ...(source.workKind === undefined ? {} : { workKind: source.workKind }),
    keywords: source.keywordLabels.flatMap((id) => {
      const label = labels.get(id);
      return label === undefined ? [] : [label];
    }),
    hasPdf: assets.some((asset) => asset.mediaType === ASSET_MEDIA_TYPE.pdf),
    searchable: hasText ? "full_text" : abstract ? "abstract_only" : "not_indexed",
    ...(openAccess === undefined ? {} : { openAccess }),
    ...(retracted === undefined ? {} : { retracted }),
    ...(citations === undefined ? {} : { citations }),
    ...(importedAt === undefined ? {} : { importedAt }),
    ...(importedFrom === undefined ? {} : { importedFrom }),
  };
}

/** The port over several libraries, in memory, behind the validating proxy. */
export function memorySourceStore(
  libraries: readonly { readonly id: string; readonly catalog: LibraryCatalog }[],
): SourceStore {
  return guardedSourceStore(
    new MemorySourceStore(libraries.flatMap((l) => sourceViews(l.catalog, l.id))),
  );
}
