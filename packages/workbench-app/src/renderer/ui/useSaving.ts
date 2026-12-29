import { t } from "@lingui/core/macro";
import { useCallback, useRef, useState } from "react";
import { messageOf, refusalOf } from "../bridge/bridge";

/** Saving a file that somebody else may have changed: one save at a time, and why it was not saved. */
export function useSaving() {
  const [conflict, setConflict] = useState<{ revision: string }>();
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string>();
  const now = useRef(false);
  /** One is being written now. */
  const busy = useCallback(() => now.current, []);

  /** There is nothing to say of the file any more. */
  const settle = useCallback(() => {
    setConflict(undefined);
    setFailure(undefined);
  }, []);
  /** Nothing when it was written, else why it was not (a conflict or a failure shows too). */
  const write = useCallback(async (work: () => Promise<void>): Promise<string | undefined> => {
    now.current = true;
    setSaving(true);
    try {
      await work();
      return undefined;
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal.code === "conflict" && refusal.revision !== undefined) {
        setConflict({ revision: refusal.revision });
        return t`The file changed on disk after it was opened.`;
      }
      const reason = messageOf(error);
      setFailure(reason);
      return reason;
    } finally {
      now.current = false;
      setSaving(false);
    }
  }, []);

  return { conflict, setConflict, saving, failure, setFailure, busy, settle, write };
}
