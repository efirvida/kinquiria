import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { EMPTY_SELECTION, type Modifiers, move, pick, type Selection } from "../../ui/selection";
import { nextOf, passes, type QueueFilter, type QueueItem, queueItems } from "./review-queue";

/** The suggestions about the vocabulary, of every kind, those that wait and those decided. */
export function useSuggestions() {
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
  const all = [pairs, keywords, themes, people, tags];
  return {
    items,
    reload,
    loading: all.some(({ loading }) => loading),
    error: all.find(({ error }) => error !== undefined)?.error,
    /** The library the pairs belong to: the project's destination library. */
    libraryId: pairs.data?.libraryId,
  };
}

/**
 * What waits for the person of those suggestions. The Library owns it: the side panel shows its count, and the list and the
 * dock share the selection. Only the person's click decides.
 */
export function useReviewQueue(active: boolean) {
  const bridge = useBridge();
  const { items, reload, error, libraryId } = useSuggestions();
  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION);
  const picked = selection.primary;
  const select = useCallback(
    (id: string | undefined) =>
      setSelection(
        id === undefined ? EMPTY_SELECTION : { selected: [id], primary: id, anchor: id },
      ),
    [],
  );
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
  // The one just decided stays in place until the person goes on.
  const shown = useMemo(
    () =>
      (items ?? []).filter(
        (item) =>
          (showDecided || item.state === "waiting" || item.id === picked) && passes(item, filters),
      ),
    [items, showDecided, picked, filters],
  );
  const current = nextOf(shown, picked);
  const order = shown.map((item) => item.id);
  // The first one is selected when nobody chose: from there goes a range.
  const from: Selection =
    current === undefined
      ? EMPTY_SELECTION
      : current.id === picked
        ? selection
        : { selected: [current.id], primary: current.id, anchor: current.id };
  return {
    items,
    shown,
    waiting: items?.filter((item) => item.state === "waiting").length,
    current,
    /** Those that wait and are selected together; none when only one is. */
    several:
      from.selected.length < 2
        ? []
        : shown.filter((item) => item.state === "waiting" && from.selected.includes(item.id)),
    isSelected: (id: string) => from.selected.includes(id),
    pick: (id: string, modifiers: Modifiers) => setSelection(pick(from, order, id, modifiers)),
    move: (delta: 1 | -1, extend: boolean) => setSelection(move(from, order, delta, extend)),
    selectAll: () =>
      setSelection({
        selected: order,
        ...(current === undefined ? {} : { primary: current.id, anchor: current.id }),
      }),
    error: failure ?? error,
    libraryId,
    select,
    filters,
    toggle: useCallback((key: QueueFilter) => {
      setSelection(EMPTY_SELECTION);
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
