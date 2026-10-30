import type { Methods, WorkbenchBridge } from "@kinquiria/workbench-server/protocol";

export type Summary = Methods["library.bibliometrics"]["result"];
export type Selection = Methods["library.bibliometrics"]["params"];
export type WorkQuery = Methods["library.bibliometrics.works"]["params"];
export type WorkPage = Methods["library.bibliometrics.works"]["result"];
export type NetworkQuery = Methods["library.network"]["params"];
export type NetworkResult = Methods["library.network"]["result"];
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
export type CountTable = Summary["byYear"];
export interface Filters {
  collection: string;
  since: string;
  until?: string;
  kind: string;
  provider: string;
}
export const EMPTY_FILTERS: Filters = { collection: "", since: "", kind: "", provider: "" };
const KINDS: Record<string, string> = {
  article: "Journal article",
  preprint: "Preprint",
  book: "Book",
  chapter: "Book chapter",
  dataset: "Dataset",
  software: "Software",
  other: "Other",
  unknown: "Unknown",
};
export const kindLabel = (kind: string): string => KINDS[kind] ?? kind;
export function activeLibrary<T extends { id: string; status: string }>(
  path: readonly T[],
  id: string | null,
): T | undefined {
  return (
    path.find((location) => location.id === id) ?? path.find((location) => location.status === "ok")
  );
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
export function coverageExplanation(years: CountTable, total: number): string {
  return total
    ? `In this selection, ${years.counted} of ${total} works have a publication year. The year chart plots those ${years.counted}; the other ${years.missing} cannot be placed on the timeline. They still count in the selection total. A gap in the chart is not proof that no work was published then.`
    : "No works match these filters, so there is no metadata to count or year-chart pattern to interpret.";
}
export function selectionParams(libraryId: string, filters: Filters): Selection {
  return {
    libraryId,
    ...(filters.collection ? { collectionId: filters.collection } : {}),
    ...(filters.since ? { yearFrom: Number(filters.since) } : {}),
    ...(filters.until ? { yearTo: Number(filters.until) } : {}),
    ...(filters.kind ? { workKind: filters.kind as NonNullable<Selection["workKind"]> } : {}),
    ...(filters.provider ? { provider: filters.provider } : {}),
  };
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
export function snapshotDates(range: Summary["citations"]["dateRange"]): string {
  return range
    ? range.from === range.to
      ? `As of ${range.from}`
      : `As of ${range.from} – ${range.to}`
    : "No dated snapshots";
}

/** The bridge cannot abort its transport, but leaving the view must release the export immediately. */
function cancellable<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener("abort", abort);
      reject(new Error("Export cancelled."));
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

/** Read-only pages are not a snapshot transaction. Refuse any observed change while paging. */
export async function collectSelection(
  bridge: Pick<WorkbenchBridge, "request" | "subscribe">,
  params: Selection,
  signal: AbortSignal,
): Promise<Pick<WorkPage, "rows" | "total" | "invalidRecords">> {
  let changed = false;
  const unsubscribe = bridge.subscribe((event) => {
    if (
      event.event === "project.changed" ||
      (event.event === "library.changed" &&
        (event.data as { libraryId: string }).libraryId === params.libraryId)
    )
      changed = true;
  });
  const check = () => {
    if (signal.aborted) throw new Error("Export cancelled.");
    if (changed) throw new Error("Library changed during export. Export refused; try again.");
  };
  const rows: WorkPage["rows"][number][] = [];
  const ids = new Set<string>();
  let offset = 0,
    total: number | undefined,
    invalidRecords = 0;
  try {
    while (true) {
      check();
      const page = await cancellable(
        bridge.request("library.bibliometrics.works", { ...params, offset, limit: 500 }),
        signal,
      );
      check();
      if (
        page.libraryId !== params.libraryId ||
        page.offset !== offset ||
        (total !== undefined && total !== page.total) ||
        (total !== undefined && invalidRecords !== page.invalidRecords) ||
        page.rows.length > 500 ||
        (page.nextOffset !== null &&
          (page.nextOffset !== offset + page.rows.length || page.nextOffset <= offset)) ||
        page.rows.some((row) => ids.has(row.sourceId))
      )
        throw new Error("Export refused: inconsistent work pages.");
      total = page.total;
      invalidRecords = page.invalidRecords;
      for (const row of page.rows) {
        if (ids.has(row.sourceId)) throw new Error("Export refused: inconsistent work pages.");
        ids.add(row.sourceId);
        rows.push(row);
      }
      if (rows.length > total || rows.length > 50_000)
        throw new Error("Export refused: inconsistent work pages.");
      if (page.nextOffset === null) {
        if (rows.length !== total) throw new Error("Export refused: inconsistent work pages.");
        check();
        return { rows, total, invalidRecords };
      }
      offset = page.nextOffset;
    }
  } finally {
    unsubscribe();
  }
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
    if (signal.aborted) throw new Error("Export cancelled.");
    if (changed)
      throw new Error("Project libraries changed during export. Export refused; try again.");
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
        throw new Error("Export refused: inconsistent project work pages.");
      total = page.total;
      selectionStatus = page.selectionStatus;
      libraries = page.libraries;
      omittedLibraries = page.omittedLibraries;
      for (const row of page.rows) {
        if (refs.has(row.qualifiedRef))
          throw new Error("Export refused: inconsistent project work pages.");
        refs.add(row.qualifiedRef);
        rows.push(row);
      }
      if (rows.length > total || rows.length > 50_000)
        throw new Error("Export refused: inconsistent project work pages.");
      if (page.nextOffset === null) {
        if (rows.length !== total)
          throw new Error("Export refused: inconsistent project work pages.");
        check();
        return { rows, total, selectionStatus, libraries, omittedLibraries };
      }
      offset = page.nextOffset;
    }
  } finally {
    unsubscribe();
  }
}

/** Browser-owned download; never turns a server pathname into a renderer file operation. */
export function downloadJSON(filename: string, value: unknown): void {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
