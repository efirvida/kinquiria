import { type RefObject, useEffect, useRef } from "react";

/**
 * Asks for the next rows of a long list before the person reaches the last one. The element that `end` is put on goes after the rows;
 * `scroller` is what moves. `rows` is how many there are: with more of them the end may still be in sight.
 */
export function useEndInSight(
  scroller: RefObject<HTMLElement | null>,
  rows: number,
  onMore: (() => void) | undefined,
): RefObject<HTMLDivElement | null> {
  const end = useRef<HTMLDivElement>(null);
  const more = useRef(onMore);
  useEffect(() => {
    more.current = onMore;
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: with more rows the end may still be in sight
  useEffect(() => {
    if (!end.current || !scroller.current) return;
    const watch = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) more.current?.();
      },
      { root: scroller.current, rootMargin: "600px" },
    );
    watch.observe(end.current);
    return () => watch.disconnect();
  }, [rows]);
  return end;
}
