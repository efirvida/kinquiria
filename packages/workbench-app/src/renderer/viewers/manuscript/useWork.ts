import { useState } from "react";
import { messageOf } from "../../bridge/refusal";

/** One request of a dialog: under way, or what it said when it could not be done. */
export function useWork(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  return {
    busy,
    failure,
    run(work: () => Promise<boolean>) {
      setBusy(true);
      setFailure(undefined);
      work().then(
        (done) => (done ? onDone() : setBusy(false)),
        (error: unknown) => {
          setFailure(messageOf(error));
          setBusy(false);
        },
      );
    },
  };
}
