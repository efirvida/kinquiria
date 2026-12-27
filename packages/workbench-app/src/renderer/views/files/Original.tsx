import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { dayOf } from "../../ui/day";
import { Icon } from "../../ui/Icon";
import type { DocumentHandle } from "../../viewers/types";

/** What the person writes in the application: it has versions, and it is not data that came from somewhere. */
const WRITTEN: ReadonlySet<string> = new Set([
  "latex",
  "markdown",
  "ipynb",
  "canvas",
  "chart",
  "figure",
]);
const CODE = /\.(bib|py|r|jl|m|sh)$/i;
const isData = ({ path, read }: DocumentHandle) =>
  !WRITTEN.has(read.format) && !CODE.test(path) && read.kept !== true;

/** In the details of a file (files.html#original): it stays as it came, here and on disk, until the person says otherwise. */
export function KeepAsItCame({ document }: { document: DocumentHandle }) {
  const { t } = useLingui();
  const bridge = useBridge();
  /** What the person said, while it is done. */
  const [asked, setAsked] = useState<boolean>();
  const [problem, setProblem] = useState<string>();
  if (!isData(document)) return null;
  const { path, dirty } = document;
  const set = async (keep: boolean) => {
    setAsked(keep);
    setProblem(undefined);
    try {
      await bridge.request("files.original", { path, keep });
      await document.reload();
    } catch (failure) {
      setProblem(messageOf(failure));
    }
    setAsked(undefined);
  };
  return (
    <>
      <label className="choice fx-original">
        <input
          type="checkbox"
          checked={asked ?? document.read.original !== undefined}
          disabled={asked !== undefined || dirty}
          onChange={(event) => void set(event.target.checked)}
        />
        <span>
          <b>
            <Trans>Keep as it came</Trans>
          </b>
          <span className="meta">
            {dirty
              ? t`Save your changes first, or undo them.`
              : t`For original data. It cannot be changed here, and a script cannot write on it. You work on a copy.`}
          </span>
        </span>
      </label>
      {problem !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {problem}
        </p>
      )}
    </>
  );
}

/** Over a file that is kept as it came. A program that is not this one can still change it, and then it is said. */
export function OriginalNotice({
  at,
  changed,
  onSaveCopy,
}: {
  at: string;
  changed: boolean;
  onSaveCopy(): void;
}) {
  const day = dayOf(at);
  return (
    <div className={`notice is-slim${changed ? " is-warn" : ""}`} role="status">
      <Icon name={changed ? "alert" : "lock"} />
      <p>
        {changed ? (
          <Trans>
            <b>It is not as it came.</b> Another program changed this file after {day}, when you
            said to keep it.
          </Trans>
        ) : (
          <Trans>
            <b>Original data.</b> It is kept as it came since {day}. To change it, work on a copy.
          </Trans>
        )}
      </p>
      <button className="btn btn-sm" type="button" onClick={onSaveCopy}>
        <Trans>Save a copy</Trans>
      </button>
    </div>
  );
}
