import { type KeyboardEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";

/** The row of a list to which a key goes from this one: the arrows, Home and End. Nothing for another key. */
export function rowTo(key: string, at: number, count: number): number | undefined {
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: count - 1 }[key];
  return to === undefined || count === 0 ? undefined : Math.max(0, Math.min(count - 1, to));
}

/**
 * Chooses a row and gives it the focus before the key that asked for it ends: the next key, however soon it comes, is of the row that is seen
 * chosen. Focus given a frame later would send that key to the row before, or take the focus from the dialog it opened.
 */
export function goToRow(choose: () => void, row: () => HTMLElement | null | undefined): void {
  flushSync(choose);
  row()?.focus();
}

/** Arrow keys, Home and End move the focus along a list of buttons, and Enter or Space press one. */
export function useRoving(count: number) {
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const [stop, setStop] = useState(0);
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const at = items.current.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const next = rowTo(event.key, at, count);
    if (next === undefined) return;
    event.preventDefault();
    setStop(next);
    items.current[next]?.focus();
  };
  return {
    onKeyDown,
    ref: (index: number) => (element: HTMLButtonElement | null) => {
      items.current[index] = element;
    },
    tabIndex: (index: number) => (index === Math.min(stop, count - 1) ? 0 : -1),
    onFocus: (index: number) => () => setStop(index),
  };
}
