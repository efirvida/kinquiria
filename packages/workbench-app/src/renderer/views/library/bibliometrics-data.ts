import type { Methods, WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import { msg } from "@lingui/core/runtime-macro";
import { i18n } from "../../i18n/language.ts";
import { isoDay } from "../../ui/day.ts";

export type ProjectSummary = Methods["project.bibliometrics"]["result"];
export type ProjectSelection = Methods["project.bibliometrics"]["params"];
export type ProjectWorkQuery = Methods["project.bibliometrics.works"]["params"];
export type ProjectWorkPage = Methods["project.bibliometrics.works"]["result"];
export type ProjectNetworkQuery = Methods["project.network"]["params"];
export type ProjectNetworkResult = Methods["project.network"]["result"];
export type ProjectSelectionExport = Pick<
  ProjectWorkPage,
  "rows" | "total" | "selectionStatus" | "libraries" | "omittedLibraries"
>;
export type CountTable = ProjectSummary["byYear"];
export interface Filters {
  collection: string;
  since: string;
  until?: string;
  kind: string;
  provider: string;
}
export const EMPTY_FILTERS: Filters = { collection: "", since: "", kind: "", provider: "" };
/** How many of the three filters of the page are on. */
export const filtersOn = (filters: Filters): number =>
  [filters.collection, filters.since, filters.kind].filter((value) => value !== "").length;

/** The kind of a work, in words; a kind this version does not know is shown as it is stored. */
export function kindLabel(kind: string): string {
  const labels: Record<string, () => string> = {
    article: () => i18n._(msg`Journal article`),
    preprint: () => i18n._(msg`Preprint`),
    book: () => i18n._(msg`Book`),
    chapter: () => i18n._(msg`Book chapter`),
    dataset: () => i18n._(msg`Dataset`),
    software: () => i18n._(msg`Software`),
    other: () => i18n._(msg`Other`),
    unknown: () => i18n._(msg`Unknown`),
  };
  return labels[kind]?.() ?? kind;
}

/** A country as the person's language names it; its key is its two-letter code when the source gave one. */
export function countryName(row: { readonly key: string; readonly label?: string }): string {
  if (/^[A-Z]{2}$/.test(row.key) && row.key !== "ZZ")
    return new Intl.DisplayNames([i18n.locale || "en"], { type: "region" }).of(row.key) ?? row.key;
  return row.label ?? row.key;
}

export function activeLibrary<T extends { id: string; status: string }>(
  path: readonly T[],
  id: string | null,
): T | undefined {
  return (
    path.find((location) => location.id === id) ?? path.find((location) => location.status === "ok")
  );
}
/** Every year from the first to the last, in order; one with no work counts 0, so that the time between two is seen. */
export function everyYear<Row extends { readonly key: string; readonly count: number }>(
  rows: readonly Row[],
): (Row | { key: string; label: string; count: number })[] {
  if (rows.length === 0) return [];
  const held = new Map(rows.map((row) => [Number(row.key), row]));
  const first = Math.min(...held.keys());
  return Array.from({ length: Math.max(...held.keys()) - first + 1 }, (_, at) => {
    const key = String(first + at);
    return held.get(first + at) ?? { key, label: key, count: 0 };
  });
}

/** Inclusive, consecutive five-year windows, newest first; never anchored to the clock. */
export function fiveYearPeriods(years: readonly number[]): { from: number; to: number }[] {
  if (!years.length) return [];
  const earliest = Math.min(...years),
    latest = Math.max(...years);
  const periods = [];
  for (let to = latest; to >= earliest; to -= 5) periods.push({ from: to - 4, to });
  return periods;
}
export function projectSelectionParams(filters: Filters): ProjectSelection {
  return {
    ...(filters.collection ? { collectionId: filters.collection } : {}),
    ...(filters.since ? { yearFrom: Number(filters.since) } : {}),
    ...(filters.until ? { yearTo: Number(filters.until) } : {}),
    ...(filters.kind
      ? { workKind: filters.kind as NonNullable<ProjectSelection["workKind"]> }
      : {}),
    ...(filters.provider ? { provider: filters.provider } : {}),
  };
}
/** When the counts were read: one date, or the first and the last. */
export function countedOn(range: ProjectSummary["citations"]["dateRange"]): string {
  if (range === null) return "";
  const [from, to] = [isoDay(range.from), isoDay(range.to)];
  return from === to ? from : `${from} – ${to}`;
}

/** The bridge cannot abort its transport, but leaving the view must release the export immediately. */
function cancellable<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener("abort", abort);
      reject(new Error(i18n._(msg`Export cancelled.`)));
    };
    signal.addEventListener("abort", abort, { once: true });
    pending.then(
      (value) => {
        signal.removeEventListener("abort", abort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", abort);
        reject(error);
      },
    );
    if (signal.aborted) abort();
  });
}

/** Collect one globally paginated project export, rejecting any observed project/library change. */
export async function collectProjectSelection(
  bridge: Pick<WorkbenchBridge, "request" | "subscribe">,
  params: ProjectSelection,
  projectLibraryIds: readonly string[],
  signal: AbortSignal,
): Promise<ProjectSelectionExport> {
  let changed = false;
  const unsubscribe = bridge.subscribe((event) => {
    if (
      event.event === "project.changed" ||
      (event.event === "library.changed" &&
        projectLibraryIds.includes((event.data as { libraryId: string }).libraryId))
    )
      changed = true;
  });
  const check = () => {
    if (signal.aborted) throw new Error(i18n._(msg`Export cancelled.`));
    if (changed)
      throw new Error(
        i18n._(msg`The libraries of the project changed during the export. Try again.`),
      );
  };
  const rows: ProjectWorkPage["rows"][number][] = [];
  const refs = new Set<string>();
  let offset = 0,
    total: number | undefined;
  let selectionStatus: ProjectWorkPage["selectionStatus"] | undefined;
  let libraries: ProjectWorkPage["libraries"] | undefined;
  let omittedLibraries: ProjectWorkPage["omittedLibraries"] | undefined;
  try {
    while (true) {
      check();
      const page = await cancellable(
        bridge.request("project.bibliometrics.works", { ...params, offset, limit: 500 }),
        signal,
      );
      check();
      if (
        page.offset !== offset ||
        page.limit !== 500 ||
        (total !== undefined && total !== page.total) ||
        (selectionStatus !== undefined && page.selectionStatus !== selectionStatus) ||
        (libraries !== undefined && JSON.stringify(page.libraries) !== JSON.stringify(libraries)) ||
        (omittedLibraries !== undefined &&
          JSON.stringify(page.omittedLibraries) !== JSON.stringify(omittedLibraries)) ||
        page.rows.length > 500 ||
        (page.nextOffset !== null &&
          (page.nextOffset !== offset + page.rows.length || page.nextOffset <= offset)) ||
        page.rows.some((row) => refs.has(row.qualifiedRef))
      )
        throw new Error(i18n._(msg`The export could not be made. Try again.`));
      total = page.total;
      selectionStatus = page.selectionStatus;
      libraries = page.libraries;
      omittedLibraries = page.omittedLibraries;
      for (const row of page.rows) {
        if (refs.has(row.qualifiedRef))
          throw new Error(i18n._(msg`The export could not be made. Try again.`));
        refs.add(row.qualifiedRef);
        rows.push(row);
      }
      if (rows.length > total || rows.length > 50_000)
        throw new Error(i18n._(msg`The export could not be made. Try again.`));
      if (page.nextOffset === null) {
        if (rows.length !== total)
          throw new Error(i18n._(msg`The export could not be made. Try again.`));
        check();
        return { rows, total, selectionStatus, libraries, omittedLibraries };
      }
      offset = page.nextOffset;
    }
  } finally {
    unsubscribe();
  }
}

/** A provider under its own name; one this version does not know is shown as it is stored. */
export const providerName = (id: string): string =>
  ({ openalex: "OpenAlex", crossref: "Crossref", datacite: "DataCite" })[id] ?? id;
