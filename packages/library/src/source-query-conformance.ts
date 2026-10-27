/**
 * The conformance suite of the library query port (ADR-0027 decision 5). Every engine is given
 * these views and must answer these queries exactly; an engine is accepted only when it does.
 */
import type { SourceQuery, SourceQueryResult, SourceView } from "./source-query.js";

const view = (v: Partial<SourceView> & Pick<SourceView, "sourceId" | "title">): SourceView => ({
  qualifiedRef: `lib:${v.sourceId}`,
  libraryId: "lib",
  authors: [],
  keywords: [],
  hasPdf: false,
  searchable: "not_indexed",
  ...v,
});

export const CONFORMANCE_VIEWS: readonly SourceView[] = [
  view({
    sourceId: "S-1",
    title: "Wake steering of the IEA 15 MW turbine",
    authors: ["Ana Gómez", "Li Wei"],
    firstAuthor: "Ana Gómez",
    year: 2024,
    doi: "10.1/a",
    keywords: ["wake", "control"],
    hasPdf: true,
    searchable: "full_text",
    openAccess: true,
    citations: 12,
  }),
  view({
    sourceId: "S-2",
    title: "Floating platform dynamics",
    authors: ["Li Wei"],
    firstAuthor: "Li Wei",
    year: 2023,
    keywords: ["floating"],
    searchable: "abstract_only",
    citations: 3,
  }),
  view({
    sourceId: "S-3",
    title: "Blade fatigue under turbulent inflow",
    authors: ["José Pérez"],
    firstAuthor: "José Pérez",
    year: 2024,
    doi: "10.1/c",
    keywords: ["fatigue", "wake"],
    hasPdf: true,
    searchable: "full_text",
    retracted: true,
  }),
  view({
    sourceId: "S-4",
    title: "An untitled preprint",
    libraryId: "lab",
    qualifiedRef: "lab:S-4",
  }),
];

export interface ConformanceCase {
  readonly name: string;
  readonly query: SourceQuery;
  /** Expected total, and either the source ids in order or the groups. */
  readonly expect: {
    readonly total: number;
    readonly ids?: readonly string[];
    readonly groups?: SourceQueryResult["groups"];
  };
}

export const CONFORMANCE_CASES: readonly ConformanceCase[] = [
  {
    name: "no filter returns everything, in stored order",
    query: {},
    expect: { total: 4, ids: ["S-1", "S-2", "S-3", "S-4"] },
  },
  {
    name: "a bare value is equality",
    query: { where: { hasPdf: true } },
    expect: { total: 2, ids: ["S-1", "S-3"] },
  },
  {
    name: "range on a number",
    query: { where: { year: { $gte: 2024 } } },
    expect: { total: 2, ids: ["S-1", "S-3"] },
  },
  {
    name: "a missing value never matches a range",
    query: { where: { year: { $lt: 2030 } } },
    expect: { total: 3, ids: ["S-1", "S-2", "S-3"] },
  },
  {
    name: "contains ignores case and accents",
    query: { where: { title: { $contains: "WAKE" } } },
    expect: { total: 1, ids: ["S-1"] },
  },
  {
    name: "contains on an array matches any element",
    query: { where: { authors: { $contains: "perez" } } },
    expect: { total: 1, ids: ["S-3"] },
  },
  {
    name: "equality on an array matches any element",
    query: { where: { keywords: "wake" } },
    expect: { total: 2, ids: ["S-1", "S-3"] },
  },
  {
    name: "in and nin",
    query: {
      where: {
        searchable: { $in: ["abstract_only", "not_indexed"] },
        libraryId: { $nin: ["lab"] },
      },
    },
    expect: { total: 1, ids: ["S-2"] },
  },
  {
    name: "exists false finds the gaps",
    query: { where: { doi: { $exists: false } } },
    expect: { total: 2, ids: ["S-2", "S-4"] },
  },
  {
    name: "or and nor",
    query: { where: { $or: [{ year: 2023 }, { retracted: true }], $nor: [{ hasPdf: true }] } },
    expect: { total: 1, ids: ["S-2"] },
  },
  {
    name: "not on a field",
    query: { where: { year: { $not: { $eq: 2024 } } } },
    expect: { total: 2, ids: ["S-2", "S-4"] },
  },
  {
    name: "sort descending puts missing values last",
    query: { sort: [{ field: "citations", order: "desc" }] },
    expect: { total: 4, ids: ["S-1", "S-2", "S-3", "S-4"] },
  },
  {
    name: "sort by two fields",
    query: { sort: [{ field: "year", order: "desc" }, { field: "title" }] },
    expect: { total: 4, ids: ["S-3", "S-1", "S-2", "S-4"] },
  },
  {
    name: "paging keeps the total",
    query: { sort: [{ field: "sourceId" }], limit: 2, offset: 1 },
    expect: { total: 4, ids: ["S-2", "S-3"] },
  },
  {
    name: "group by a scalar counts missing as null",
    query: { groupBy: "year" },
    expect: {
      total: 4,
      groups: [
        { value: 2024, count: 2 },
        { value: 2023, count: 1 },
        { value: null, count: 1 },
      ],
    },
  },
  {
    name: "group by an array counts each element",
    query: { where: { libraryId: "lib" }, groupBy: "keywords" },
    expect: {
      total: 3,
      groups: [
        { value: "wake", count: 2 },
        { value: "control", count: 1 },
        { value: "fatigue", count: 1 },
        { value: "floating", count: 1 },
      ],
    },
  },
];

/** Queries every engine must refuse, with the word the message must contain. */
export const CONFORMANCE_REFUSALS: readonly {
  readonly query: unknown;
  readonly message: RegExp;
}[] = [
  { query: { where: { colour: "red" } }, message: /unknown field colour/ },
  { query: { where: { year: { $regex: "20" } } }, message: /\$regex does not apply to year/ },
  { query: { where: { year: "2024" } }, message: /year expects a number/ },
  {
    query: { where: { hasPdf: { $contains: "x" } } },
    message: /\$contains does not apply to hasPdf/,
  },
  { query: { where: { $where: "1" } }, message: /unknown operator \$where/ },
  { query: { sort: [{ field: "authors" }] }, message: /single-valued field/ },
  { query: { select: ["title"] }, message: /unknown query key select/ },
];
