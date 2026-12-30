/** What was asked for, or a failure as soon as nobody waits for it. */
export async function unlessOver<T>(work: Promise<T>, over: AbortSignal | undefined): Promise<T> {
  if (over === undefined) return work;
  let stop: () => void = () => undefined;
  const stopped = new Promise<never>((_, reject) => {
    stop = () => reject(over.reason);
    if (over.aborted) stop();
    else over.addEventListener("abort", stop, { once: true });
  });
  // Whichever of them comes second has nobody to tell.
  work.catch(() => undefined);
  return Promise.race([work, stopped]).finally(() => over.removeEventListener("abort", stop));
}
