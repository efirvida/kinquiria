/**
 * Something the application looks at by itself while it is open: a first time soon after the project opens, and then again
 * and again. Two looks never run together, and waiting for the next one keeps nothing open.
 */
export interface Pace {
  /** Milliseconds after the project opens, and then between the end of a look and the next. */
  first?: number;
  every?: number;
}

export function createRegularLook(options: Pace & { look(closed: () => boolean): Promise<void> }) {
  let closed = false;
  let timer: NodeJS.Timeout | undefined;
  let working: Promise<void> = Promise.resolve();
  const plan = (after: number) => {
    if (closed) return;
    timer = setTimeout(() => {
      working = options
        .look(() => closed)
        .catch(() => undefined)
        .then(() => plan(options.every ?? 60 * 60 * 1000));
    }, after);
    timer.unref();
  };
  plan(options.first ?? 30_000);
  return {
    async close(): Promise<void> {
      closed = true;
      clearTimeout(timer);
      await working;
    },
  };
}
