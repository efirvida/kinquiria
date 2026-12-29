/** Takes what is asked one at a time, in the order it was asked: a check and the write that follows it are one step. */
export function inTurn() {
  let tail: Promise<unknown> = Promise.resolve();
  const take = <T>(work: () => T | Promise<T>): Promise<T> => {
    const run = tail.then(work, work);
    tail = run.catch(() => undefined);
    return run;
  };
  /** Ends when all that was asked until now has ended, well or not. */
  take.settled = async (): Promise<void> => {
    await tail;
  };
  return take;
}
