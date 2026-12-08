import { type ReactNode, useCallback, useRef, useState } from "react";
import type { UnsavedDocument } from "../../unsaved";
import { CloseAsk } from "./CloseAsk";
import { type Answer, answerClose, type Failure } from "./closeAsk";

interface Asking {
  /** The documents with unsaved edits, in the order listed. Each saves by its own save. */
  documents: readonly UnsavedDocument[];
  failure?: Failure;
  /** The person saved, or chose not to (`answer`): go on with what was asked (close the tab, switch project, close the window). */
  proceed(answer: "save" | "discard"): void;
  /** The person cancelled: nothing happened. */
  cancelled?(): void;
}

/**
 * The close question (files-close-unsaved.html): `begin` opens it for documents with unsaved edits, and `dialog` is the one dialog to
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
      const outcome = await answerClose(asking.documents, choice);
      if (outcome.closed) {
        setAsking(undefined);
        asking.proceed(choice === "discard" ? "discard" : "save");
      } else if (choice === "cancel") {
        setAsking(undefined);
        asking.cancelled?.();
      } else {
        const { failure: _old, ...rest } = asking;
        setAsking({
          ...rest,
          documents: asking.documents.filter((document) => document.dirty()),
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
        <CloseAsk
          files={asking.documents.map((document) => document.path)}
          failure={asking.failure}
          onAnswer={(a) => void answer(a)}
        />
      ),
  };
}
