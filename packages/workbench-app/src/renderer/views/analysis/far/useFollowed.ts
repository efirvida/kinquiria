import type { Events, WorkbenchBridge } from "@kinquiria/workbench-server";
import { useEffect, useRef } from "react";
import type { Run } from "./FarRuns";

/** What was just done there has a moment to write its files. */
const SOON_MS = 1_500;
/** What prints without end does not have the folders read without end: from the end of a reading to the next one. */
const REST_MS = 5_000;

/**
 * Nobody tells what changes in a folder of another computer: it is read again after what may have written in it, which is a run
 * that goes on or ends, the terminal, and Python. `application` is the bridge that hears of every folder. While the window is not
 * looked at nothing is read: it is when the person comes back.
 */
export function useFollowed(
  application: WorkbenchBridge,
  folder: string,
  runs: readonly Run[],
  read: () => Promise<unknown>,
): void {
  const again = useRef(read);
  again.current = read;
  const stale = useRef<() => void>(() => undefined);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let reading = false;
    let rested = 0;
    let missed = false;
    const plan = () => {
      if (reading) missed = true;
      else timer ??= setTimeout(work, Math.max(SOON_MS, rested - Date.now()));
    };
    const work = async () => {
      timer = undefined;
      if (document.hidden) return;
      reading = true;
      await again.current().catch(() => undefined);
      reading = false;
      rested = Date.now() + REST_MS;
      if (missed) plan();
      missed = false;
    };
    stale.current = plan;
    const leave = application.subscribe((told) => {
      if (told.event === "folders.said") {
        if ((told.data as Events["folders.said"]).folder === folder) plan();
      } else if (told.event === "folders.python") {
        const { id, event, data } = told.data as Events["folders.python"];
        const isOver =
          event === "notebook.run.done" ||
          (event === "console.entry" &&
            (data as Events["console.entry"]).entry.status !== "running");
        if (id === folder && isOver) plan();
      }
    });
    return () => {
      leave();
      clearTimeout(timer);
      stale.current = () => undefined;
    };
  }, [application, folder]);
  const states = runs.map(({ id, state }) => `${id} ${state}`).join();
  const known = useRef(states);
  useEffect(() => {
    if (known.current === states) return;
    known.current = states;
    stale.current();
  }, [states]);
}
