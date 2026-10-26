import { type RefObject, useEffect, useRef } from "react";

/** Keep a scrolling region at its end while new content arrives, unless the person scrolled up to read. */
export function useFollowEnd(
  log: RefObject<HTMLElement | null>,
  content: readonly unknown[],
): void {
  const following = useRef(true);
  useEffect(() => {
    const element = log.current;
    if (!element) return;
    const onScroll = () => {
      following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
    };
    element.addEventListener("scroll", onScroll);
    return () => element.removeEventListener("scroll", onScroll);
  }, [log]);
  useEffect(() => {
    const element = log.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [log, ...content]);
}
