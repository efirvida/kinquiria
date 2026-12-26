import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { Size } from "../../pdf/ReaderPages";
import { ZOOMS } from "./ReaderToolbar";

const clamp = (value: number) => Math.max(0.25, Math.min(4, Math.round(value * 100) / 100));
const MARGIN = 32;

/** The zoom of the pages: by steps, to the width or the whole of the page on show, or with Ctrl and the wheel. */
export function useZoom(
  gutter: RefObject<HTMLDivElement | null>,
  /** The size at scale 1 of the page on show. */
  pageSize: () => Size,
  /** The pages are on screen: the wheel is read from then on. */
  ready: boolean,
) {
  const [zoom, setZoom] = useState(1.1);
  const size = useRef(pageSize);
  size.current = pageSize;
  // Ctrl+wheel (and a trackpad pinch, which arrives as one) zooms the page instead of the window.
  useEffect(() => {
    const box = gutter.current;
    if (box === null || !ready) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setZoom((now) => clamp(now * Math.exp(-event.deltaY * 0.002)));
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    return () => box.removeEventListener("wheel", onWheel);
  }, [gutter, ready]);
  const step = useCallback(
    (by: 1 | -1) =>
      setZoom(
        (now) =>
          (by > 0
            ? ZOOMS.find((candidate) => candidate > now + 0.001)
            : ZOOMS.findLast((candidate) => candidate < now - 0.001)) ?? now,
      ),
    [],
  );
  const fit = useCallback(
    (what: "width" | "page") => {
      const box = gutter.current;
      if (box === null) return;
      const { width, height } = size.current();
      const wide = (box.clientWidth - MARGIN) / width;
      setZoom(
        clamp(what === "width" ? wide : Math.min(wide, (box.clientHeight - MARGIN) / height)),
      );
    },
    [gutter],
  );
  return { zoom, step, fit };
}
