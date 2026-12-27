import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import {
  collectProjectSelection,
  EMPTY_FILTERS,
  type Filters,
  fiveYearPeriods,
  type ProjectSelection,
  type ProjectSelectionExport,
  type ProjectSummary,
  type ProjectWorkQuery,
  projectSelectionParams,
} from "./bibliometrics-data";
import type { Location } from "./types";

export type BibliometricsView = "charts" | "network" | "missing";

/** A dot of the network that a link reaches. */
export interface LinkedDot {
  readonly id: string;
  readonly label: string;
}

/** What the Details of the page show: the works behind a row or a dot, or one work. */
export type Chosen =
  | {
      readonly type: "works";
      readonly kind: NonNullable<ProjectWorkQuery["dimension"]> | "dot";
      readonly title: string;
      /** How the server finds the works; without it the dot is one work. */
      readonly query?: Pick<ProjectWorkQuery, "dimension" | "key">;
      readonly qualifiedRef?: string;
      readonly linked?: readonly LinkedDot[];
    }
  | { readonly type: "work"; readonly qualifiedRef: string };

export interface BibliometricsState {
  readonly path: readonly Location[];
  readonly view: BibliometricsView;
  setView(view: BibliometricsView): void;
  readonly filters: Filters;
  setFilter(field: "collection" | "since" | "kind" | "provider", value: string): void;
  clearFilters(): void;
  readonly params: ProjectSelection;
  readonly data: ProjectSummary | undefined;
  readonly loading: boolean;
  readonly error: string | undefined;
  /** The chart over the whole page, by the id of its block. */
  readonly full: string | undefined;
  setFull(id: string | undefined): void;
  readonly chosen: Chosen | undefined;
  /** The list a work was opened from. */
  readonly back: (Chosen & { type: "works" }) | undefined;
  choose(chosen: Chosen): void;
  /** Opens the dot of the network with this id, as a chip of the Details asks. */
  readonly inspect: { current: ((id: string) => void) | undefined };
  exportWorks(save: (page: ProjectSelectionExport) => void): void;
  readonly exporting: boolean;
}

/** The state of the Bibliometrics page: the selection, its counts, and what is chosen in it. */
export function useBibliometrics(
  shown: boolean,
  path: readonly Location[],
  onChosen: () => void,
): BibliometricsState {
  const bridge = useBridge();
  const [view, setView] = useState<BibliometricsView>("charts");
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [full, setFull] = useState<string>();
  const [chosen, setChosen] = useState<Chosen>();
  const [back, setBack] = useState<Chosen & { type: "works" }>();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string>();
  const running = useRef<AbortController | null>(null);
  const inspect = useRef<((id: string) => void) | undefined>(undefined);
  const params = useMemo(() => projectSelectionParams(filters), [filters]);
  const request = useRequest("project.bibliometrics", shown ? params : null);
  useEvent("project.changed", request.reload);
  useEvent("library.changed", (event) => {
    if (path.some((location) => location.id === event.libraryId)) request.reload();
  });
  useEffect(() => {
    if (!shown) setFull(undefined);
    return () => running.current?.abort();
  }, [shown]);
  return {
    path,
    view,
    setView: (next) => {
      setFull(undefined);
      setView(next);
    },
    filters,
    setFilter: (field, value) => {
      const period =
        field === "since"
          ? fiveYearPeriods(request.data?.choices.years ?? []).find(
              (item) => String(item.from) === value,
            )
          : undefined;
      setFilters((current) => ({
        ...current,
        [field]: value,
        ...(field === "since" ? { until: period === undefined ? "" : String(period.to) } : {}),
      }));
    },
    clearFilters: () => setFilters((current) => ({ ...EMPTY_FILTERS, provider: current.provider })),
    params,
    data: request.data,
    loading: request.loading,
    error: exportError ?? request.error,
    full,
    setFull: useCallback((id) => setFull(id), []),
    chosen,
    back,
    choose: (next) => {
      setChosen(next);
      if (next.type === "works") setBack(next);
      onChosen();
    },
    inspect,
    exporting,
    exportWorks: (save) => {
      if (running.current !== null) return;
      const controller = new AbortController();
      running.current = controller;
      setExporting(true);
      setExportError(undefined);
      collectProjectSelection(
        bridge,
        params,
        path.map((location) => location.id),
        controller.signal,
      )
        .then(save, (error: unknown) => {
          if (!controller.signal.aborted) setExportError(messageOf(error));
        })
        .finally(() => {
          running.current = null;
          setExporting(false);
        });
    },
  };
}
