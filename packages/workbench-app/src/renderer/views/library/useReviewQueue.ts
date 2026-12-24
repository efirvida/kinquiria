import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { nextOf, passes, type QueueFilter, type QueueItem, queueItems } from "./review-queue";

/**
 * The suggestions about the vocabulary that wait for the person, and the ones decided. The Library owns it: the side
 * panel shows its count, and the list and the dock share the selection. Only the person's click decides.
 */
export function useReviewQueue(active: boolean) {
  const bridge = useBridge();
  const pairs = useRequest("vocabulary.proposals.list", {});
  const keywords = useRequest("keywords.infer.list", {});
  const themes = useRequest("taxonomy.themes.list", {});
  const tags = useRequest("notes.tags.list", {});
  const people = useRequest("library.people.list", {});
  const reload = () => {
    pairs.reload();
    keywords.reload();
    themes.reload();
    tags.reload();
    people.reload();
  };
  useEvent("vocabulary.proposals.changed", reload);
  useEvent("keywords.changed", keywords.reload);
  useEvent("taxonomy.changed", themes.reload);
  useEvent("library.changed", people.reload);
  const [picked, setPicked] = useState<string>();
  const [filters, setFilters] = useState<ReadonlySet<QueueFilter>>(new Set());
  const [showDecided, setShowDecided] = useState(false);
  const [failure, setFailure] = useState<string>();
  // Looking for words that are spelled alike asks no model: it happens when the page opens.
  const running = useRef(false);
  useEffect(() => {
    if (!active || running.current) return;
    running.current = true;
    bridge
      .request("vocabulary.proposals.generate", {})
      .catch((error: unknown) => setFailure(messageOf(error)))
      .finally(() => {
        running.current = false;
      });
  }, [active, bridge]);
  const items = useMemo(
    () =>
      pairs.data === undefined ||
      keywords.data === undefined ||
      themes.data === undefined ||
      people.data === undefined
        ? undefined
        : queueItems(
            pairs.data.proposals,
            keywords.data.proposals,
            themes.data.proposals,
            people.data.proposals,
            tags.data?.proposals,
          ),
    [pairs.data, keywords.data, themes.data, people.data, tags.data],
  );
  // The one just decided stays in place until the person goes on.
  const shown = useMemo(
    () =>
      (items ?? []).filter(
        (item) =>
          (showDecided || item.state === "waiting" || item.id === picked) && passes(item, filters),
      ),
    [items, showDecided, picked, filters],
  );
  return {
    items,
    shown,
    waiting: items?.filter((item) => item.state === "waiting").length,
    current: nextOf(shown, picked),
    error: failure ?? pairs.error ?? keywords.error ?? themes.error ?? people.error ?? tags.error,
    /** The library the pairs belong to: the project's destination library. */
    libraryId: pairs.data?.libraryId,
    select: setPicked,
    filters,
    toggle: useCallback((key: QueueFilter) => {
      setPicked(undefined);
      setFilters((current) => {
        const next = new Set(current);
        if (!next.delete(key)) next.add(key);
        return next;
      });
    }, []),
    clear: useCallback(() => setFilters(new Set()), []),
    showDecided,
    setShowDecided,
    reload,
  };
}
export type ReviewQueue = ReturnType<typeof useReviewQueue>;
export const libraryOf = (item: QueueItem, queue: ReviewQueue): string | undefined =>
  "pair" in item
    ? queue.libraryId
    : item.kind === "keyword"
      ? item.keyword.libraryId
      : item.kind === "person"
        ? item.people.libraryId
        : item.theme.libraryId;
