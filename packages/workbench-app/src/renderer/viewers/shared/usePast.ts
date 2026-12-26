import { useCallback, useRef } from "react";

/** How many changes can be taken back. */
const MOST = 200;

/** The changes of a file that a viewer works on as a whole, to go back and forward again. `now`: the text as it is. */
export function usePast(now: () => string, write: (text: string) => void) {
  const latest = useRef({ now, write });
  latest.current = { now, write };
  const past = useRef<string[]>([]);
  const ahead = useRef<string[]>([]);
  /** `joined`: it goes on with the change before (a drag, a word being typed), and is undone with it. */
  const change = useCallback((next: string, joined = false) => {
    if (!joined) {
      past.current.push(latest.current.now());
      if (past.current.length > MOST) past.current.shift();
      ahead.current = [];
    }
    latest.current.write(next);
  }, []);
  /** Whether there was somewhere to go. */
  const go = useCallback((from: typeof past, to: typeof past): boolean => {
    const one = from.current.pop();
    if (one === undefined) return false;
    to.current.push(latest.current.now());
    latest.current.write(one);
    return true;
  }, []);
  const undo = useCallback(() => go(past, ahead), [go]);
  const redo = useCallback(() => go(ahead, past), [go]);
  return { change, undo, redo };
}
