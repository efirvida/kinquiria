import { Trans, useLingui } from "@lingui/react/macro";
import { Icon, type IconName } from "../../ui/Icon";
import type { Operations, Row, RowState } from "./useOperation";

/** The icon and the colour class of each state of a row. */
const LOOK: Readonly<Record<RowState, readonly [IconName, string]>> = {
  asking: ["refresh", ""],
  done: ["check", "is-on"],
  limited: ["clock", "is-wait"],
  unavailable: ["ban", "is-off"],
  failed: ["alert", "is-error"],
  cancelled: ["minus-circle", "is-off"],
};

function RowItem({ row }: { row: Row }) {
  const { t, i18n } = useLingui();
  const number = (n: number) => n.toLocaleString(i18n.locale);
  const words: Record<RowState, string> = {
    asking: t`Asking`,
    done: t`Done`,
    limited: t`Rate limited`,
    unavailable: t`Unavailable`,
    failed: t`Failed`,
    cancelled: t`Cancelled`,
  };
  const [icon, tone] = LOOK[row.state];
  const { asked } = row;
  const returned = number(row.returned);
  // A source says how many match in all; a walk through the references counts up to its budget.
  const all = row.id === undefined ? asked : row.total;
  return (
    <li>
      <span className="srun-name">{row.name}</span>
      {asked ? (
        <span
          className="progress"
          role="progressbar"
          aria-label={row.name}
          aria-valuemin={0}
          aria-valuemax={asked}
          aria-valuenow={Math.min(row.returned, asked)}
          aria-valuetext={t`${returned} of ${number(asked)}`}
        >
          <span style={{ width: `${Math.min(100, Math.round((100 * row.returned) / asked))}%` }} />
        </span>
      ) : (
        <span />
      )}
      <span className="srun-n">
        {row.state === "unavailable" ? (
          "–"
        ) : all ? (
          <Trans>
            <b>{returned}</b> of {number(all)}
          </Trans>
        ) : (
          <b>{returned}</b>
        )}
      </span>
      <span className={`st st-sm ${tone}`.trim()} data-state={row.state}>
        <Icon name={icon} />
        {words[row.state]}
      </span>
    </li>
  );
}

/** A search in progress: one row for each source, then Cancel; the cancelled state, and the refusal when too many run. */
export function ProgressStrip({ operations }: { operations: Operations }) {
  const { t, i18n } = useLingui();
  const { operation, refused } = operations;
  if (operation === undefined && refused === undefined) return null;
  const over = operation?.phase === "cancelled";
  const works = (
    operation === undefined
      ? 0
      : operation.kind === "expand"
        ? (operation.rows[1]?.returned ?? 0)
        : operation.rows.reduce((sum, row) => sum + row.returned, 0)
  ).toLocaleString(i18n.locale);
  return (
    <div className="srun-slot" id="prog-slot">
      {operation !== undefined && (
        <section
          className={`srun${over ? " is-over" : ""}`}
          id="prog"
          aria-labelledby="prog-title"
          aria-busy={!over}
        >
          <div className="srun-head">
            <Icon name={over ? "minus-circle" : "refresh"} />
            <h2 id="prog-title">{over ? operation.over : operation.title}</h2>
            <span className="meta" id="prog-sub" role="status" aria-live="polite">
              {operation.sub} ·{" "}
              <Trans>
                <b>{works}</b> works so far
              </Trans>
            </span>
            <span className="grow" />
            {!over && (
              <button
                className="btn btn-sm"
                type="button"
                id="prog-cancel"
                onClick={() => void operations.cancel()}
              >
                <Icon name="x" />
                <Trans>Cancel</Trans>
              </button>
            )}
          </div>
          <ul className="srun-list" id="prog-list" aria-label={t`Sources`}>
            {operation.rows.map((row) => (
              <RowItem key={row.id ?? row.name} row={row} />
            ))}
          </ul>
        </section>
      )}
      {over && (
        <div className="cit-note" id="prog-cancelled" role="status">
          <Icon name="minus-circle" />
          <span>
            <Trans>
              <b>Cancelled</b>: nothing was kept. The works that had come were discarded, and your
              library is as it was.
            </Trans>
          </span>
        </div>
      )}
      {refused !== undefined && (
        <div className="cit-note is-warn" id="prog-busy" role="alert">
          <Icon name="alert" />
          <span>
            <b>
              {refused.running > 0 ? (
                <Trans>
                  {refused.running} searches are already running (at most {refused.most} at once).
                </Trans>
              ) : (
                refused.message
              )}
            </b>{" "}
            <Trans>
              Nothing was started. Cancel one, or wait for one to finish, then try again.
            </Trans>
          </span>
        </div>
      )}
    </div>
  );
}
