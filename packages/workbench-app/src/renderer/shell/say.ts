/** What went wrong in work that has no place of its own on the screen: a message says it, wherever the person is (`Toasts`). */
export interface Said {
  readonly title: string;
  readonly meta: string;
  /** Where it can be done again, or seen. */
  readonly href: string;
}

let hear: ((said: Said) => void) | undefined;
/** Said while the workbench was still being drawn. */
let kept: Said[] = [];

export function say(said: Said): void {
  if (hear === undefined) kept.push(said);
  else hear(said);
}

/** One listener, the one that draws the messages. */
export function listen(listener: (said: Said) => void): () => void {
  hear = listener;
  for (const said of kept) listener(said);
  kept = [];
  return () => {
    if (hear === listener) hear = undefined;
  };
}
