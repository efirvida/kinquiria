import { useCallback, useEffect, useRef, useState } from "react";
import { ofProject } from "../../ui/of-project";

/** How many changes can be taken back. */
const MOST = 200;

interface Changes {
  readonly past: string[];
  readonly ahead: string[];
  /** The text when the file was left. */
  readonly text: string;
}
/** The changes of each file that was left, until the window closes. */
const left = ofProject(new Map<string, Changes>());

/**
 * The changes of a file that a viewer works on as a whole, to go back and forward again. `now`: the text as it is. `path` names the
 * file: who goes to another tab and returns can still go back, unless something else changed the file meanwhile.
 */
export function usePast(path: string, now: () => string, write: (text: string) => void) {
  const latest = useRef({ now, write });
  latest.current = { now, write };
  const [was] = useState(() => {
    const known = left.get(path);
    return known?.text === now() ? known : undefined;
  });
  const past = useRef<string[]>(was?.past ?? []);
  const ahead = useRef<string[]>(was?.ahead ?? []);
  useEffect(
    () => () => {
      left.set(path, { past: past.current, ahead: ahead.current, text: latest.current.now() });
    },
    [path],
  );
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
