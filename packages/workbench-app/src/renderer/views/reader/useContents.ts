import { type RefObject, useCallback, useLayoutEffect, useState } from "react";

const KEY = "gs-reader-contents";
/** From this width of the reader on, the contents stand beside the pages; reader-page.css has the same number. */
const ROOM = 760;

const kept = (): boolean => {
  try {
    return localStorage.getItem(KEY) !== "closed";
  } catch {
    return true;
  }
};

/**
 * Whether the contents are open. Beside the pages they are open until a person closes them, which is kept; over the pages,
 * in a narrow reader, they open when asked and close when a place is chosen.
 */
export function useContents(reader: RefObject<HTMLElement | null>) {
  const [wide, setWide] = useState(false);
  const [beside, setBeside] = useState(kept);
  const [over, setOver] = useState(false);
  useLayoutEffect(() => {
    const element = reader.current;
    if (element === null) return;
    const measure = () => setWide(element.clientWidth >= ROOM);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, [reader]);
  const open = wide ? beside : over;
  const turn = () => {
    if (!wide) return setOver(!over);
    setBeside(!beside);
    try {
      localStorage.setItem(KEY, beside ? "closed" : "open");
    } catch {
      // Storage blocked: it holds for this window.
    }
  };
  const leave = useCallback(() => setOver(false), []);
  return { open, over: !wide && over, turn, leave };
}
