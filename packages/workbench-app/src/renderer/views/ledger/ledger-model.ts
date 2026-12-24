import type { Methods } from "@kinquiria/workbench-server/protocol";
import {
  DIMENSIONS,
  type Dimension,
  OUTCOMES,
  type Outcome,
  progressOf,
} from "../../ui/claim-words";

export type Claims = Methods["ledger.claims"]["result"];
export type ClaimRow = Claims["claims"][number];
export type Damaged = Claims["damaged"][number];
export type ClaimDetail = Methods["ledger.claim"]["result"];
export type Records = Methods["ledger.records"]["result"];
export type SourceRecord = Records["sources"][number];

/** How evidence bears on a claim, in the order it is listed. */
export const RELATIONS = ["supports", "refutes", "mentions"] as const;
export type Relation = (typeof RELATIONS)[number];

/** The parts of the list the side panel offers. */
export const VIEWS = ["all", "drafts", "unsettled", "findings"] as const;
export type ViewId = (typeof VIEWS)[number];
/** What claims rest on: the other lists of the page. */
export const RECORD_KINDS = ["sources", "runs", "results"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

export type SortId = "id" | "last" | "against";

export interface Filters {
  readonly view: ViewId;
  readonly text: string;
  /** Which check `outcome` is about; none is any of the four. */
  readonly dimension: Dimension | undefined;
  readonly outcome: Outcome | undefined;
  readonly scope: string | undefined;
  readonly against: boolean;
  readonly retracted: boolean;
}

export const NO_FILTERS: Filters = {
  view: "all",
  text: "",
  dimension: undefined,
  outcome: undefined,
  scope: undefined,
  against: false,
  retracted: false,
};

/** How many of the fields of the Filters panel hold claims back. */
export const filterCount = ({ outcome, scope, against, retracted }: Filters): number =>
  [outcome, scope, against, retracted].filter(Boolean).length;

const inView = (row: ClaimRow, view: ViewId): boolean => {
  const { failed, inconclusive } = progressOf(row.states);
  return (
    view === "all" ||
    (view === "drafts" && row.status === "draft") ||
    (view === "unsettled" && failed + inconclusive > 0) ||
    (view === "findings" && row.findings.open > 0)
  );
};

export function filtered(rows: readonly ClaimRow[], filters: Filters): ClaimRow[] {
  const needle = filters.text.trim().toLowerCase();
  return rows.filter(
    (row) =>
      inView(row, filters.view) &&
      `${row.id} ${row.text} ${row.scope ?? ""}`.toLowerCase().includes(needle) &&
      (filters.outcome === undefined ||
        (filters.dimension === undefined
          ? DIMENSIONS.some(({ id }) => row.states[id] === filters.outcome)
          : row.states[filters.dimension] === filters.outcome)) &&
      (filters.scope === undefined || row.scope === filters.scope) &&
      (!filters.against || row.refuting > 0) &&
      (!filters.retracted || row.retracted),
  );
}

/** By number; the newest check first; or the most evidence against first. */
export function sorted(rows: readonly ClaimRow[], by: SortId): ClaimRow[] {
  const compare: Record<SortId, (a: ClaimRow, b: ClaimRow) => number> = {
    id: () => 0,
    last: (a, b) => (b.last?.at ?? "").localeCompare(a.last?.at ?? ""),
    against: (a, b) => b.refuting - a.refuting,
  };
  return [...rows].sort((a, b) => compare[by](a, b) || a.id.localeCompare(b.id));
}

/** What the claims apply to, each once. */
export const scopesOf = (rows: readonly ClaimRow[]): string[] =>
  [...new Set(rows.flatMap((row) => (row.scope === undefined ? [] : [row.scope])))].sort();

/** The check that stands for a dimension of a claim, and the last one an earlier version of it had. */
export function standing(claim: ClaimDetail, dimension: Dimension) {
  const lines = claim.checks.filter((line) => line.dimension === dimension);
  const current = lines.filter((line) => line.current);
  return {
    now: current.find((line) => line.outcome === claim.states[dimension]) ?? current[0],
    before: lines.find((line) => !line.current),
  };
}

/** A view the person kept: what the list shows and in which order. */
export interface SavedView {
  readonly name: string;
  readonly filters: Filters;
  readonly sort: SortId;
}

const keyOf = (project: string) => `gs-claims-views:${project}`;
const isOneOf = <T>(values: readonly T[], value: unknown): value is T =>
  values.includes(value as T);
function readView(value: unknown): SavedView[] {
  const { name, filters, sort } = (value ?? {}) as Partial<Record<keyof SavedView, unknown>>;
  if (typeof name !== "string" || typeof filters !== "object" || filters === null) return [];
  const kept = filters as Partial<Record<keyof Filters, unknown>>;
  const dimensions = DIMENSIONS.map(({ id }) => id);
  return [
    {
      name,
      sort: isOneOf(["id", "last", "against"] as const, sort) ? sort : "id",
      filters: {
        view: isOneOf(VIEWS, kept.view) ? kept.view : "all",
        text: typeof kept.text === "string" ? kept.text : "",
        dimension: isOneOf(dimensions, kept.dimension) ? kept.dimension : undefined,
        outcome: isOneOf(OUTCOMES, kept.outcome) ? kept.outcome : undefined,
        scope: typeof kept.scope === "string" ? kept.scope : undefined,
        against: kept.against === true,
        retracted: kept.retracted === true,
      },
    },
  ];
}

/** The views kept for a project on this computer, as the panel sizes and the columns of the Library are. */
export function readViews(project: string): readonly SavedView[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(keyOf(project)) ?? "[]");
    return Array.isArray(stored) ? stored.flatMap(readView) : [];
  } catch {
    return [];
  }
}
export function storeViews(project: string, views: readonly SavedView[]): void {
  try {
    localStorage.setItem(keyOf(project), JSON.stringify(views));
  } catch {
    // Without storage the views last until the window closes.
  }
}
