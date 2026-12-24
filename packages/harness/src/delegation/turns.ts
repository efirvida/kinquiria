/** Places for tasks that run at the same time: who finds none waits, in order. */
export class Turns {
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly places: number) {}

  /** Resolves when there is a place, or when `signal` aborts; the caller gives it back with {@link leave} in both cases. */
  async take(signal: AbortSignal): Promise<void> {
    while (this.running >= this.places && !signal.aborted)
      await new Promise<void>((resolve) => {
        const go = (): void => {
          signal.removeEventListener("abort", leave);
          resolve();
        };
        // Who leaves the queue must not take the turn of another.
        const leave = (): void => {
          this.waiting.splice(this.waiting.indexOf(go), 1);
          resolve();
        };
        this.waiting.push(go);
        signal.addEventListener("abort", leave, { once: true });
      });
    this.running++;
  }

  leave(): void {
    this.running--;
    this.waiting.shift()?.();
  }
}

/** The time a task may work. It stands still while the task waits for a person or for an answer. */
export class WorkClock {
  private left: number;
  private since = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pauses = 0;

  constructor(
    ms: number,
    private readonly over: () => void,
  ) {
    this.left = ms;
    this.run();
  }

  private run(): void {
    this.since = Date.now();
    this.timer = setTimeout(this.over, Math.max(0, this.left));
  }
  pause(): void {
    if (this.pauses++ > 0) return;
    clearTimeout(this.timer);
    this.left -= Date.now() - this.since;
  }
  resume(): void {
    if (this.pauses > 0 && --this.pauses === 0) this.run();
  }
  stop(): void {
    clearTimeout(this.timer);
    this.pauses = Number.POSITIVE_INFINITY;
  }
}
