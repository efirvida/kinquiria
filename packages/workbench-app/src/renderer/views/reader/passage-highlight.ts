import { useCallback, useEffect, useRef, useState } from "react";

/** How long a cited passage stays drawn with the find-hit highlight. */
export const PASSAGE_HIGHLIGHT_MS = 8000;

/** The highlight of the passage an address cites: which address it was shown for, and whether it has been put away. */
export interface PassageHighlightState {
  readonly hash: string;
  readonly dismissed: boolean;
}

export type PassageHighlightEvent =
  | { readonly type: "address"; readonly hash: string }
  | { readonly type: "dismiss" }
  | { readonly type: "expire" };

/** A new address shows the passage again; the time running out, a find or a click in the page text puts it away. */
export function passageHighlight(
  state: PassageHighlightState,
  event: PassageHighlightEvent,
): PassageHighlightState {
  if (event.type === "address")
    return event.hash === state.hash ? state : { hash: event.hash, dismissed: false };
  return state.dismissed ? state : { ...state, dismissed: true };
}

/** The part of the clock the timer uses; tests pass their own. */
export interface PassageClock {
  readonly setTimeout: (run: () => void, ms: number) => unknown;
  readonly clearTimeout: (handle: unknown) => void;
}

const realClock: PassageClock = {
  setTimeout: (run, ms) => globalThis.setTimeout(run, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** One timer that calls `onExpire` after `ms`; starting it again restarts it, cancelling it stops it. */
export function createPassageTimer(
  onExpire: () => void,
  clock: PassageClock = realClock,
  ms: number = PASSAGE_HIGHLIGHT_MS,
): { start(): void; cancel(): void; running(): boolean } {
  let handle: unknown;
  let on = false;
  const cancel = () => {
    if (on) clock.clearTimeout(handle);
    on = false;
  };
  return {
    start() {
      cancel();
      on = true;
      handle = clock.setTimeout(() => {
        on = false;
        onExpire();
      }, ms);
    },
    cancel,
    running: () => on,
  };
}

/**
 * Whether the cited passage is still drawn. `found` is true once the passage is placed on its page: the 8 seconds count
 * from then. `dismiss` puts it away at once (a find, a click in the page text); a new `hash` shows it again.
 */
export function usePassageHighlight(
  hash: string,
  found: boolean,
  clock?: PassageClock,
): { shown: boolean; dismiss: () => void } {
  const [state, setState] = useState<PassageHighlightState>({ hash, dismissed: false });
  const current = state.hash === hash ? state : passageHighlight(state, { type: "address", hash });
  if (current !== state) setState(current);
  const shown = found && !current.dismissed;
  const clockRef = useRef(clock);
  clockRef.current = clock;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the timer restarts for a new address.
  useEffect(() => {
    if (!shown) return;
    const timer = createPassageTimer(
      () => setState((now) => passageHighlight(now, { type: "expire" })),
      clockRef.current,
    );
    timer.start();
    return () => timer.cancel();
  }, [shown, hash]);
  const dismiss = useCallback(
    () => setState((now) => passageHighlight(now, { type: "dismiss" })),
    [],
  );
  return { shown, dismiss };
}
