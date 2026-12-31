import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

/** A place on a page, in the pixels of its stage: under it goes what the passage opens. */
export interface Under {
  readonly left: number;
  readonly bottom: number;
  /** The width of the page. */
  readonly width: number;
}

const REACH = 40;
const GAP = 12;
/** What is left between it and the edge of what is seen. */
const EDGE = 4;

/** From where to where the page is seen across, in the pixels of its stage. */
function seenPart(element: HTMLElement, gutter: HTMLElement | null) {
  const stage = element.offsetParent;
  if (gutter === null || stage === null) return undefined;
  const from = gutter.getBoundingClientRect().left - stage.getBoundingClientRect().left;
  return [from + EDGE, from + gutter.clientWidth - EDGE] as const;
}

/**
 * What a passage opens, under it and inside the page, so that it scrolls with the page (reader-page.js `place`): the card
 * of a note, its form, the bar of a selection. It may reach a little over the edges of the page, and the column scrolls
 * when its foot would be out of sight.
 */
export function useBeside<E extends HTMLElement>(under: Under) {
  const box = useRef<E>(null);
  const [spot, setSpot] = useState({ left: under.left, arrow: REACH });
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const wide = element.offsetWidth;
    const gutter = element.closest<HTMLElement>(".pdf-gutter");
    // The part of the page that is seen can be narrower than the page: what opens stays in it, whole when it fits.
    const [first, last] = seenPart(element, gutter) ?? [-REACH, under.width + REACH];
    const left = Math.max(
      -REACH,
      first,
      Math.min(under.width + REACH, last, under.left + wide) - wide,
    );
    setSpot({ left, arrow: Math.max(12, Math.min(wide - 24, under.left - left + 16)) });
    if (gutter === null) return;
    const show = () => {
      const card = element.getBoundingClientRect();
      const seen = gutter.getBoundingClientRect();
      const below = card.bottom - seen.bottom + GAP;
      // Its head stays in sight when it is taller than what is seen.
      if (below > 0) gutter.scrollTop += Math.min(below, Math.max(0, card.top - seen.top - GAP));
    };
    show();
    // What it holds can come later, or grow as one writes in it.
    const grown = new ResizeObserver(show);
    grown.observe(element);
    return () => grown.disconnect();
  }, [under.left, under.width]);
  return { box, arrow: spot.arrow, style: { left: spot.left, top: under.bottom + GAP } };
}

/** The point of a card, at the passage it belongs to. */
export const Arrow = ({ at }: { at: number }): ReactNode => (
  <span className="rd-pop-arrow" aria-hidden="true" style={{ left: at }} />
);
