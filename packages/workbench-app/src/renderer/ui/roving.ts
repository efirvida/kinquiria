import { type KeyboardEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";

/** The row of a list to which a key goes from this one: the arrows, Home and End. Nothing for another key. */
export function rowTo(key: string, at: number, count: number): number | undefined {
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: count - 1 }[key];
  return to === undefined || count === 0 ? undefined : Math.max(0, Math.min(count - 1, to));
}

/** The tab to which a key goes from this one: left and right go round. Nothing for another key. */
export function tabTo(key: string, at: number, count: number): number | undefined {
  const to = { ArrowRight: at + 1, ArrowLeft: at - 1 + count, Home: 0, End: count - 1 }[key];
  return to === undefined || count === 0 ? undefined : to % count;
}

/** The keys of a list whose rows are only chosen: Enter and Space choose this one; the arrows, Home and End, the one they go to. */
export function onRowKey(
  event: KeyboardEvent<HTMLElement>,
  at: number,
  count: number,
  choose: (row: number) => void,
): void {
  const pressed = event.key === "Enter" || event.key === " ";
  const to = pressed ? at : rowTo(event.key, at, count);
  if (to === undefined) return;
  event.preventDefault();
  const rows = event.currentTarget.parentElement?.children;
  choose(to);
  (rows?.[to] as HTMLElement | undefined)?.focus();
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
