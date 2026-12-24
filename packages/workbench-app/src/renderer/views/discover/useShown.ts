import { useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import type { DiscoverShown } from "../../route";
import { foundByCitations, foundByExpansion, foundByRuns, type Verdict } from "./found";
import type { Found, RunResult } from "./types";
import { useSearchProgress } from "./useSearchProgress";

/** The runs of the search on the page, with their works; they grow while the agent works. */
function useRuns(ids: readonly string[]) {
  const bridge = useBridge();
  const key = ids.join("\n");
  const [read, setRead] = useState<{ readonly key: string; readonly runs: readonly RunResult[] }>();
  const [error, setError] = useState<string>();
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((n) => n + 1);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` reads again
  useEffect(() => {
    if (key === "") return;
    let current = true;
    Promise.all(key.split("\n").map((runId) => bridge.request("discover.run", { runId }))).then(
      (runs) => {
        if (!current) return;
        setRead({ key, runs });
        setError(undefined);
      },
      (failure: unknown) => current && setError(messageOf(failure)),
    );
    return () => {
      current = false;
    };
  }, [bridge, key, version]);
  // A second run of the same search is added to what is on screen, not put in its place.
  const first = ids[0];
  const mine = read !== undefined && first !== undefined && read.key.split("\n")[0] === first;
  return { runs: mine ? read.runs : undefined, error: key === "" ? undefined : error, reload };
}

/** The person's decision over what was read, until it is read again with it. */
function decide(work: Found, verdict: Verdict | undefined): Found {
  if (verdict === undefined) return work;
  const { relevance } = work;
  const proposal =
    relevance.by === "agent" && relevance.verdict !== undefined
      ? {
          verdict: relevance.verdict,
          ts: relevance.ts ?? "",
          ...(relevance.reason === undefined ? {} : { reason: relevance.reason }),
        }
      : relevance.proposal;
  return {
    ...work,
    relevance: { by: "person", verdict, ...(proposal === undefined ? {} : { proposal }) },
  };
}

/** What the page shows after a search, whatever made it, and the decisions taken on it. */
export function useShown(shown: DiscoverShown | undefined, runIds: readonly string[]) {
  const bridge = useBridge();
  const runs = useRuns(runIds);
  const expansion = useRequest(
    "discover.expansion",
    shown?.kind === "expansion" ? { expansionId: shown.id } : null,
  );
  const citations = useRequest(
    "discover.citations",
    shown?.kind === "citations" ? { libraryId: shown.id } : null,
  );
  const reload = () => {
    runs.reload();
    expansion.reload();
    citations.reload();
  };
  useEvent("discover.changed", reload);
  useEvent("discover.citations.changed", citations.reload);
  useEvent("library.changed", reload);
  useEvent("agent.state", reload);
  useSearchProgress(reload);
  // Citations change: an answer older than the server's threshold is asked for again as it is opened, once.
  const asked = useRef(new Set<string>());
  const [refreshing, setRefreshing] = useState(false);
  const [refused, setRefused] = useState<string>();
  const view = citations.data;
  useEffect(() => {
    if (view === undefined || view.asOf === null || !view.due || view.blocked !== undefined) return;
    if (asked.current.has(view.libraryId)) return;
    asked.current.add(view.libraryId);
    setRefreshing(true);
    bridge
      .request("discover.citations.refresh", { libraryId: view.libraryId })
      .then(
        () => setRefused(undefined),
        (failure: unknown) => setRefused(messageOf(failure)),
      )
      .finally(() => setRefreshing(false));
  }, [bridge, view]);

  const [decided, setDecided] = useState<ReadonlyMap<string, Verdict>>(new Map());
  const read = useMemo(() => {
    if (shown?.kind === "expansion")
      return expansion.data?.expansion.id === shown.id
        ? foundByExpansion(expansion.data)
        : undefined;
    if (shown?.kind === "citations")
      return view?.libraryId === shown.id ? foundByCitations(view) : undefined;
    return runs.runs === undefined ? undefined : foundByRuns(runs.runs);
  }, [shown?.kind, shown?.id, expansion.data, view, runs.runs]);
  const found = useMemo(
    () => read && { ...read, works: read.works.map((work) => decide(work, decided.get(work.key))) },
    [read, decided],
  );
  const mark = (key: string, verdict: Verdict | undefined) =>
    setDecided((now) => {
      const next = new Map(now);
      if (verdict === undefined) next.delete(key);
      else next.set(key, verdict);
      return next;
    });
  return {
    found,
    runs: runs.runs ?? [],
    expansion: shown?.kind === "expansion" ? expansion.data?.expansion : undefined,
    citations: shown?.kind === "citations" ? view : undefined,
    refreshing,
    error: refused ?? runs.error ?? expansion.error ?? citations.error,
    reload,
    /** Shown at once; when it cannot be kept, it goes back and the failure is thrown. */
    judge: async (key: string, verdict: Verdict) => {
      mark(key, verdict);
      try {
        await bridge.request("discover.judge", { keys: [key], verdict });
      } catch (failure) {
        mark(key, undefined);
        throw failure;
      }
    },
  };
}
