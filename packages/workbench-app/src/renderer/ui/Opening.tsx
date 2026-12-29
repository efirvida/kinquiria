import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useState } from "react";
import { baseName, formatBytes } from "./paths";

/** What opens at once says nothing: a word that goes as it comes is a blink. */
const AT_ONCE = 300;

/** How much of a file has come from where it is, in bytes. */
export interface Come {
  readonly bytes: number;
  readonly of: number;
}

/** A file while it is read, in the place of its viewer (files.html#opening, analysis-folder.html#opening). */
export function Opening({
  path,
  come,
  children,
}: {
  path: string;
  come?: Come | undefined;
  /** What can be done meanwhile. */
  children?: ReactNode;
}) {
  const { t } = useLingui();
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), AT_ONCE);
    return () => clearTimeout(timer);
  }, []);
  if (!late) return null;
  const name = baseName(path);
  const said = t`Opening ${name}…`;
  const percent = come === undefined ? 0 : Math.floor((100 * come.bytes) / Math.max(come.of, 1));
  const here = formatBytes(come?.bytes ?? 0);
  const all = formatBytes(come?.of ?? 0);
  return (
    <div className="fx-opening">
      <p role="status">{said}</p>
      {come === undefined ? (
        <span className="progress is-indet" role="progressbar" aria-label={said}>
          <span />
        </span>
      ) : (
        <>
          <span
            className="progress"
            role="progressbar"
            aria-label={said}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <span style={{ width: `${percent}%` }} />
          </span>
          <p className="meta tnum">{t`${here} of ${all}`}</p>
        </>
      )}
      {children !== undefined && <div className="card-actions">{children}</div>}
    </div>
  );
}
