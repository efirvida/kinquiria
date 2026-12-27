import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";

/** The foot of the dock (chart-data.html): what comes after what is being done. */
export function ChartFoot({
  step,
  ready,
  onTake,
  onGo,
  onStraighten,
  onSave,
  onReplace,
}: {
  /** `chart` and `corners` go before a step; `changed` is a table that somebody else wrote on. */
  step: "chart" | "corners" | "axes" | "series" | "data" | "changed";
  /** What the step needs is there. */
  ready: boolean;
  onTake(): void;
  onGo(step: "series" | "data"): void;
  /** The corners are used, or are let go. */
  onStraighten(yes: boolean): void;
  onSave(): void;
  onReplace(): void;
}) {
  const next = (run: () => void, words: ReactNode, able = ready) => (
    <button className="btn btn-primary" type="button" disabled={!able} onClick={run}>
      {words}
    </button>
  );
  switch (step) {
    case "chart":
      return next(onTake, <Trans>Next: axes</Trans>);
    case "corners":
      return (
        <>
          <button className="btn" type="button" onClick={() => onStraighten(false)}>
            <Trans>Cancel</Trans>
          </button>
          {next(() => onStraighten(true), <Trans>Straighten</Trans>)}
        </>
      );
    case "axes":
      return next(() => onGo("series"), <Trans>Next: series</Trans>);
    case "series":
      return next(() => onGo("data"), <Trans>Next: data</Trans>);
    case "changed":
      return next(onReplace, <Trans>Write it over the changed table</Trans>, true);
    case "data":
      return next(onSave, <Trans>Save as CSV</Trans>);
  }
}
