import type { Methods } from "@kinquiria/workbench-server/protocol";
import { DIMENSIONS, type Dimension, type Outcome } from "../../ui/ClaimChip";

export type Claims = Methods["ledger.claims"]["result"];
export type ClaimRow = Claims["claims"][number];
export type ClaimDetail = Methods["ledger.claim"]["result"];

export const PAGE_SIZE = 10;

/** The saved views the Ledger keeps: each one is a preset of the filters (ledger.html's "Saved views"). */
export const VIEWS = [
  { id: "all", label: "All claims", icon: "list-checks" },
  { id: "drafts", label: "Drafts to promote", icon: "bookmark" },
  { id: "refuted", label: "Refuted or inconclusive", icon: "bookmark" },
  { id: "findings", label: "Open findings", icon: "bookmark" },
] as const;
export type ViewId = (typeof VIEWS)[number]["id"];

/** Views the page draws that no record can fill yet, and why. */
export const UNBUILT_VIEWS = [
  { label: "Chapter 4 claims", reason: "a claim is not bound to a chapter of a manuscript yet" },
  { label: "Retracted", reason: "only a source is retracted in the ledger, never a claim" },
] as const;

export const SORTS = [
  { id: "id", label: "id" },
  { id: "last", label: "last check" },
  { id: "revision", label: "revision" },
] as const;
export type SortId = (typeof SORTS)[number]["id"];

export interface Filters {
  /** The Claims kind is the only one with records; unchecked, nothing is listed. */
  claims: boolean;
  text: string;
  dimension: Dimension;
  states: readonly Outcome[];
  scope: string | undefined;
  openFindings: boolean;
  needsPerson: boolean;
  view: ViewId;
}

export const NO_FILTERS: Filters = {
  claims: true,
  text: "",
  dimension: "semantic-support",
  states: [],
  scope: undefined,
  openFindings: false,
  needsPerson: false,
  view: "all",
};

const isOpen = (row: ClaimRow) => row.findings.open > 0;
const unsettled = (row: ClaimRow) =>
  DIMENSIONS.some(({ id }) => row.states[id] === "fail" || row.states[id] === "inconclusive");

/** The claims a view holds before any other filter is applied. */
export const inView = (row: ClaimRow, view: ViewId): boolean =>
  view === "all" ||
  (view === "drafts" && row.status === "draft") ||
  (view === "refuted" && unsettled(row)) ||
  (view === "findings" && isOpen(row));

export function filtered(rows: readonly ClaimRow[], filters: Filters): ClaimRow[] {
  if (!filters.claims) return [];
  const needle = filters.text.trim().toLowerCase();
  return rows.filter(
    (row) =>
      inView(row, filters.view) &&
      (needle === "" ||
        row.id.toLowerCase().includes(needle) ||
        row.text.toLowerCase().includes(needle)) &&
      (filters.states.length === 0 || filters.states.includes(row.states[filters.dimension])) &&
      (filters.scope === undefined || row.scope === filters.scope) &&
      (!filters.openFindings || isOpen(row)) &&
      (!filters.needsPerson || row.status === "draft"),
  );
}

/** The newest first for the last check; the highest first for the revision; the id ascending. */
export function sorted(rows: readonly ClaimRow[], by: SortId): ClaimRow[] {
  const compare: Record<SortId, (a: ClaimRow, b: ClaimRow) => number> = {
    id: (a, b) => a.id.localeCompare(b.id),
    last: (a, b) => (b.last?.at ?? "").localeCompare(a.last?.at ?? ""),
    revision: (a, b) => b.revision - a.revision,
  };
  return [...rows].sort((a, b) => compare[by](a, b) || a.id.localeCompare(b.id));
}

/** The distinct scopes of the claims with how many claims each has, most first. */
export function scopes(rows: readonly ClaimRow[]): { scope: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows)
    if (row.scope !== undefined) counts.set(row.scope, (counts.get(row.scope) ?? 0) + 1);
  return [...counts]
    .map(([scope, count]) => ({ scope, count }))
    .sort((a, b) => b.count - a.count || a.scope.localeCompare(b.scope));
}

/** How many claims each saved view holds. */
export const viewCount = (counts: Claims["counts"], view: ViewId): number =>
  view === "all"
    ? counts.claims
    : view === "drafts"
      ? counts.byStatus.draft
      : view === "refuted"
        ? counts.refutedOrInconclusive
        : counts.withOpenFindings;

/** The initials of a person's name for an avatar: "Priya Nair" is "PN". */
export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");

/** One of the six author colours, the same for the same name. */
export function authorColour(name: string): number {
  let hash = 0;
  for (const character of name) hash = (hash * 31 + character.charCodeAt(0)) % 6;
  return hash + 1;
}
