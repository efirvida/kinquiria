/**
 * What ended in the project while the person looked elsewhere (ADR-0013 decision 16): the tasks of the application, the
 * sessions of the agent and the reviews. The server hears every event, so it is the one that knows when work began and
 * ended; "For you" reads it, and a window that is closed or loaded again loses nothing. Only the last ones are kept, in one
 * file of the project's hidden folder. The file is a memory for the person and no record of the research: one that cannot be
 * read is begun again.
 */
import type { EndedWork, Events } from "./methods.js";
import { validateResult, type WorkbenchEvent } from "./protocol.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";

export const ENDED_WORK_KEPT = 20;

type Step = "under-way" | "finished" | "other";

export function createEndedWork(options: {
  readonly file: string;
  readonly now: () => Date;
  /** Something ended, or began. */
  readonly changed: () => void;
  readonly stepOf: (review: string) => Step | undefined;
}) {
  const began = new Map<string, number>();
  /** Reviews that worked since the project was opened: an old one that is read again has not just finished. */
  const reviewed = new Set<string>();
  let kept: readonly EndedWork[] | undefined;

  const read = (): readonly EndedWork[] => {
    if (kept !== undefined) return kept;
    let stored: unknown;
    try {
      stored = (readConfiguration(options.file) as { ended?: unknown }).ended;
    } catch {}
    kept = (Array.isArray(stored) ? stored : []).filter(
      (one): one is EndedWork =>
        validateResult("work.ended", { ended: [one], began: {} }).length === 0,
    );
    return kept;
  };

  const start = (id: string): void => {
    if (began.has(id)) return;
    began.set(id, options.now().getTime());
    options.changed();
  };
  const end = (id: string, make: (at: number, key: string) => EndedWork): void => {
    if (!began.delete(id)) return;
    const at = options.now().getTime();
    kept = [make(at, `${id} ${at}`), ...read()].slice(0, ENDED_WORK_KEPT);
    try {
      writeConfiguration(options.file, { ended: kept });
    } catch {
      // A project that cannot be written still says in this window what ended.
    }
    options.changed();
  };

  return {
    observe({ event, data }: WorkbenchEvent): void {
      if (event === "task.updated") {
        const { task } = data as Events["task.updated"];
        if (task.state === "running" || task.state === "queued") start(task.id);
        else end(task.id, (at, key) => ({ kind: "task", key, at, task }));
      } else if (event === "agent.state") {
        const { sessionId: id, state, message } = data as Events["agent.state"];
        if (state === "working") start(id);
        // One that asks has not ended.
        else if (state !== "needs_you")
          end(id, (at, key) => ({
            kind: "session",
            key,
            at,
            id,
            failed: state === "error",
            ...(message === undefined ? {} : { message }),
          }));
      } else if (event === "review.changed") {
        const { id } = data as Events["review.changed"];
        const step = options.stepOf(id);
        if (step === "under-way") {
          reviewed.add(id);
          start(id);
        } else if (step === "finished" && reviewed.delete(id)) {
          start(id);
          end(id, (at, key) => ({ kind: "review", key, at, id }));
        } else if (began.delete(id)) options.changed();
      }
    },
    list: () => ({ ended: read(), began: Object.fromEntries(began) }),
  };
}
