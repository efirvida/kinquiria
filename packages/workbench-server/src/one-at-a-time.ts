/** Work asked for again while it runs is joined, not started twice: one run at a time for each key. */
export function oneAtATime<T>() {
  const running = new Map<string, Promise<T>>();
  return (key: string, run: () => Promise<T>): Promise<T> => {
    const earlier = running.get(key);
    if (earlier !== undefined) return earlier;
    const next = run().finally(() => running.delete(key));
    running.set(key, next);
    return next;
  };
}
