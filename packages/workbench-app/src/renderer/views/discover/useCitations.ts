import { useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";

/**
 * The Citations snapshot of one library. Citations change, so opening the mode refreshes a snapshot that is
 * older than the server's threshold (once per library per visit); the Refresh button asks again on request.
 */
export function useCitations(libraryId: string, active: boolean) {
  const bridge = useBridge();
  const view = useRequest("discover.citations", libraryId ? { libraryId } : null);
  useEvent("discover.citations.changed", view.reload);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string>();
  const asked = useRef(new Set<string>());
  const refresh = async () => {
    if (!libraryId || refreshing) return;
    setRefreshing(true);
    setError(undefined);
    try {
      await bridge.request("discover.citations.refresh", { libraryId });
      view.reload();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setRefreshing(false);
    }
  };
  const data = view.data;
  // biome-ignore lint/correctness/useExhaustiveDependencies: one automatic refresh per library and visit
  useEffect(() => {
    if (!active || !data || data.libraryId !== libraryId || !data.due || data.blocked) return;
    if (asked.current.has(libraryId)) return;
    asked.current.add(libraryId);
    void refresh();
  }, [active, data, libraryId]);
  useEffect(() => {
    if (!active) asked.current.clear();
  }, [active]);
  return {
    data: data?.libraryId === libraryId ? data : undefined,
    refreshing,
    refresh,
    reload: view.reload,
    error: error ?? view.error,
  };
}
export type Citations = ReturnType<typeof useCitations>;
