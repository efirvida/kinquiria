import type { WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useEvent } from "../../bridge/bridge";
import type { ImportReport } from "./useBibImport";

/** `aside`: the person closed the dialog while it went on, so what it brought does not change the page they are on. */
export type OnRead = (report: ImportReport, aside: boolean) => void;

/** The reading of the library of another program: how far it is, and the ways to stop it or to leave it going on. */
export function useBringing(
  name: string,
  { onRead, onClose }: { onRead: OnRead; onClose(): void },
) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string>();
  const [far, setFar] = useState<{ done: number; total: number }>();
  const aside = useRef(false);
  const stop = useRef<HTMLButtonElement>(null);
  // The button that was pressed is gone, and the keyboard goes to the one in its place.
  useEffect(() => {
    if (reading) stop.current?.focus();
  }, [reading]);
  useEvent("library.bringing", (data) => setFar(data as { done: number; total: number }));

  const begin = async (
    ask: (bridge: WorkbenchBridge) => Promise<Omit<ImportReport, "name">>,
  ): Promise<void> => {
    setReading(true);
    setError(undefined);
    setFar(undefined);
    try {
      onRead({ name, ...(await ask(bridge)) }, aside.current);
    } catch (failure) {
      setError(messageOf(failure));
      setReading(false);
    }
  };
  const close = () => {
    aside.current = true;
    onClose();
  };
  const { done = 0, total = 0 } = far ?? {};
  const said =
    far === undefined
      ? t`Reading ${name}…`
      : t`${done} of ${plural(total, { one: "# reference", other: "# references" })}`;
  return {
    reading,
    error,
    close,
    begin,
    /** In the place of what was asked, while it is read. */
    progress: (
      <>
        <p role="status">{said}</p>
        <span
          className={`progress${far === undefined ? " is-indet" : ""}`}
          role="progressbar"
          aria-label={t`Reading ${name}…`}
          {...(far === undefined
            ? {}
            : { "aria-valuemin": 0, "aria-valuemax": total, "aria-valuenow": done })}
        >
          <span {...(total === 0 ? {} : { style: { width: `${(100 * done) / total}%` } })} />
        </span>
        <p className="meta">
          <Trans>You can close this: it goes on. If you stop it, what was read stays.</Trans>
        </p>
      </>
    ),
    stop: (
      <button
        ref={stop}
        className="btn"
        type="button"
        onClick={() => void bridge.request("library.bringing.stop", {}).catch(() => undefined)}
      >
        <Trans>Stop</Trans>
      </button>
    ),
  };
}
