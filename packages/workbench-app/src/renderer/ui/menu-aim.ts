import { type PointerEvent, type RefObject, useEffect, useRef } from "react";

interface Point {
  readonly x: number;
  readonly y: number;
}

/** How far past the corners of the submenu a hand may aim. */
const SLACK = 12;
/** A hand that stops on another row this long wants that row. */
const REST_MS = 300;
/** The direction is taken over some moves: of one alone, a pixel up or down says nothing. */
const MOVES = 4;

/** The pointer goes from one point to the other in the direction of a card at its side. */
export function goesTo(
  from: Point,
  to: Point,
  card: { left: number; right: number; top: number; bottom: number },
): boolean {
  const edge = from.x <= card.left ? card.left : card.right;
  const far = edge - from.x;
  const moved = to.x - from.x;
  if (far === 0 || moved === 0 || Math.sign(far) !== Math.sign(moved)) return false;
  // Where it would be on reaching the card.
  const y = from.y + ((to.y - from.y) * far) / moved;
  return y >= card.top - SLACK && y <= card.bottom + SLACK;
}

/**
 * The way to a submenu crosses other rows: while the pointer goes to it, they do not close it. `choose` is told of each row
 * entered, at once or, on that way, when the pointer turns or rests.
 */
export function useAim(menu: RefObject<HTMLElement | null>) {
  const path = useRef<Point[]>([]);
  const waiting = useRef<{ choose(): void; timer: number }>(undefined);
  const forget = () => {
    clearTimeout(waiting.current?.timer);
    waiting.current = undefined;
  };
  useEffect(() => () => clearTimeout(waiting.current?.timer), []);
  const aims = (event: PointerEvent): boolean => {
    const card = menu.current?.querySelector(".is-sub")?.getBoundingClientRect();
    const from = path.current[0];
    return (
      card !== undefined &&
      from !== undefined &&
      goesTo(from, { x: event.clientX, y: event.clientY }, card)
    );
  };
  const wait = (choose: () => void) => {
    forget();
    const timer = window.setTimeout(() => {
      waiting.current = undefined;
      choose();
    }, REST_MS);
    waiting.current = { choose, timer };
  };
  return {
    onRow(event: PointerEvent, choose: () => void) {
      if (aims(event)) return wait(choose);
      forget();
      choose();
    },
    onMove(event: PointerEvent) {
      const held = waiting.current;
      if (held !== undefined) {
        if ((event.target as Element).closest(".is-sub") !== null) forget();
        else if (aims(event)) wait(held.choose);
        else {
          forget();
          held.choose();
        }
      }
      path.current = [...path.current, { x: event.clientX, y: event.clientY }].slice(-MOVES);
    },
  };
}
