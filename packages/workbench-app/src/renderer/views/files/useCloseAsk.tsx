import { type ReactNode, useCallback, useRef, useState } from "react";
import { CloseAsk } from "./CloseAsk";
import { type Answer, answerClose, type Failure } from "./closeAsk";
import type { DocumentStore } from "./documents";

/** The buffers a question is about: what it reads, and what it writes when the person says Save. */
type Buffers = Pick<DocumentStore, "state" | "dirtyPaths">;

interface Asking {
  store: Buffers;
  /** The files with unsaved text, in the order of the tabs. */
  paths: readonly string[];
  failure?: Failure;
  /** The person saved, or chose not to: go on with what was asked (close the tab, switch project, close the window). */
  proceed(): void;
  /** The person cancelled: nothing happened. */
  cancelled?(): void;
}

/**
 * The close question (files-close-unsaved.html): `begin` opens it for files with unsaved text, and `dialog` is the one dialog to
 * render. A Save that fails keeps the question open on the file that failed; Save again retries what is still unsaved.
 */
export function useCloseAsk(): {
  begin(asking: Omit<Asking, "failure">): void;
  open: boolean;
  dialog: ReactNode;
} {
  const [asking, setAsking] = useState<Asking>();
  const working = useRef(false);
  const begin = useCallback((next: Omit<Asking, "failure">) => setAsking(next), []);

  const answer = async (choice: Answer) => {
    if (asking === undefined || working.current) return;
    working.current = true;
    try {
      const outcome = await answerClose(asking.store, asking.paths, choice);
      if (outcome.closed) {
        setAsking(undefined);
        asking.proceed();
      } else if (choice === "cancel") {
        setAsking(undefined);
        asking.cancelled?.();
      } else {
        const { failure: _old, ...rest } = asking;
        setAsking({
          ...rest,
          paths: asking.store.dirtyPaths(asking.paths),
          ...(outcome.failure !== undefined ? { failure: outcome.failure } : {}),
        });
      }
    } finally {
      working.current = false;
    }
  };

  return {
    begin,
    open: asking !== undefined,
    dialog:
      asking === undefined ? null : (
        <CloseAsk files={asking.paths} failure={asking.failure} onAnswer={(a) => void answer(a)} />
      ),
  };
}
