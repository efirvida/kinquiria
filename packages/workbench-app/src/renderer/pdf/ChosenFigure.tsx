import type { Rect } from "@kinquiria/library/annotations";
import { type PointerEvent as ReactPointerEvent, useState } from "react";
import { type Corner, withCorner } from "./figures";

const CORNERS: readonly Corner[] = ["nw", "ne", "sw", "se"];

/** The frame of what is chosen, with a corner to take at each end (reader.html, `rd-region is-chosen`). */
export function ChosenFigure({
  rect,
  name,
  scale,
  page,
  pointOf,
  onChange,
}: {
  rect: Rect;
  name: string;
  scale: number;
  /** The size of the page at scale 1. */
  page: { readonly width: number; readonly height: number };
  /** A point of the window in points of the page. */
  pointOf(clientX: number, clientY: number): { x: number; y: number } | undefined;
  onChange(rect: Rect): void;
}) {
  const [moved, setMoved] = useState<Rect>();
  const [x, y, width, height] = moved ?? rect;
  const move = (corner: Corner) => (event: ReactPointerEvent) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const to = pointOf(event.clientX, event.clientY);
    if (to !== undefined) setMoved(withCorner(rect, corner, to, page));
  };
  return (
    <div
      className="rd-region is-chosen"
      aria-hidden="true"
      style={{ left: x * scale, top: y * scale, width: width * scale, height: height * scale }}
    >
      <span className="rd-region-name">{name}</span>
      {CORNERS.map((corner) => (
        // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: a corner is for the pointer; the click it ends in is not one on the page
        <span
          key={corner}
          className={`rd-handle is-${corner}`}
          onPointerDown={(event) => {
            event.stopPropagation();
            event.preventDefault();
            if (event.button === 0) event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={move(corner)}
          onPointerUp={() => {
            if (moved !== undefined) onChange(moved);
            setMoved(undefined);
          }}
          onClick={(event) => event.stopPropagation()}
        />
      ))}
    </div>
  );
}
