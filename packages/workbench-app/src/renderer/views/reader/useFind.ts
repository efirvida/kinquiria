import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { findMatches, type Match, type PageText } from "./anchor";

/** Find in this document: what is asked, the matches on the pages read so far, and the one that is shown. */
export function useFind(
  texts: ReadonlyMap<number, PageText>,
  /** How many pages have been read: the text map grows with it. */
  scanned: number,
  goTo: (page: number) => void,
) {
  // A new object asks for the caret again, while it is open.
  const [asked, setAsked] = useState<object>();
  const [query, setQueryNow] = useState("");
  const [at, setAt] = useState(0);
  const open = asked !== undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `scanned` stands for the growing text map.
  const hits = useMemo(() => {
    const found: { page: number; match: Match }[] = [];
    if (!open || query.trim() === "") return found;
    for (const [page, text] of texts)
      for (const match of findMatches(text.text, query)) found.push({ page, match });
    return found.sort((a, b) => a.page - b.page || a.match.start - b.match.start);
  }, [open, query, texts, scanned]);
  const index = Math.min(at, Math.max(0, hits.length - 1));
  const hit = hits[index];
  const followed = useRef("");
  useEffect(() => {
    // The page follows the match when the person moves between matches or types something else.
    const signature = `${query}|${at}|${hit?.page}`;
    if (hit === undefined || signature === followed.current) return;
    followed.current = signature;
    goTo(hit.page);
  }, [hit, query, at, goTo]);
  const matchesOf = useCallback(
    (page: number) => {
      const matches = hits.filter((item) => item.page === page).map((item) => item.match);
      return {
        matches,
        current:
          hit?.page === page
            ? matches.findIndex(({ start }) => start === hit.match.start)
            : undefined,
      };
    },
    [hits, hit],
  );
  return {
    asked,
    query,
    count: hits.length,
    index,
    matchesOf,
    setQuery: (next: string) => {
      setQueryNow(next);
      setAt(0);
    },
    open: () => setAsked({}),
    close: () => setAsked(undefined),
    step: (by: 1 | -1) => hits.length > 0 && setAt((now) => (now + by + hits.length) % hits.length),
  };
}
