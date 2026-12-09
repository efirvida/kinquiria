import { Icon, type IconName } from "../../ui/Icon";
import type { Operations, Row, RowState } from "./useOperation";

/** discover.html `STATUS`: the icon, the words and the colour class of each row state. */
const STATUS: Readonly<Record<RowState, readonly [IconName, string, string]>> = {
  asking: ["refresh", "Asking", ""],
  done: ["check", "Done", "is-on"],
  limited: ["clock", "Rate limited", "is-wait"],
  unavailable: ["ban", "Unavailable", "is-off"],
  failed: ["alert", "Failed", "is-error"],
  cancelled: ["minus-circle", "Cancelled", "is-off"],
};
const num = (n: number) => n.toLocaleString("en-US");

function RowItem({ row, expand }: { row: Row; expand: boolean }) {
  const [icon, words, tone] = STATUS[row.state];
  const asked = row.asked;
  const valuetext =
    asked === undefined
      ? ""
      : expand
        ? `${num(row.returned)} of ${num(asked)} requests`
        : `${num(row.returned)} of ${num(asked)} asked for`;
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
          aria-valuetext={valuetext}
        >
          <span style={{ width: `${Math.min(100, Math.round((100 * row.returned) / asked))}%` }} />
        </span>
      ) : (
        <span />
      )}
      <span className="srun-n">
        {expand ? (
          asked ? (
            <>
              <b>{num(row.returned)}</b> of {num(asked)}
            </>
          ) : (
            <b>{num(row.returned)}</b>
          )
        ) : row.total ? (
          <>
            <b>{num(row.returned)}</b> of {num(row.total)}
          </>
        ) : row.state === "unavailable" ? (
          <>
            <span aria-hidden="true">—</span>
            <span className="sr-only">none</span>
          </>
        ) : (
          <>
            <b>{num(row.returned)}</b> so far
          </>
        )}
      </span>
      <span className={`st st-sm ${tone}`.trim()} data-state={row.state}>
        <Icon name={icon} />
        {words}
      </span>
    </li>
  );
}

/**
 * A search in progress (discover.html `#prog-slot`): one row per provider, then Cancel; the cancelled
 * state, and the refusal when the most that can run at once already do. The slot is always drawn; what is
 * not shown is hidden, as in the mockup.
 */
export function ProgressStrip({ operations }: { operations: Operations }) {
  const { operation, refused } = operations;
  const over = operation?.phase === "cancelled";
  const expand = operation?.kind === "expand";
  const works = operation
    ? expand
      ? (operation.rows[1]?.returned ?? 0)
      : operation.rows.reduce((sum, row) => sum + row.returned, 0)
    : 0;
  return (
    <div className="srun-slot" id="prog-slot">
      <section
        className={`srun${over ? " is-over" : ""}`}
        id="prog"
        aria-labelledby="prog-title"
        aria-busy={operation ? !over : undefined}
        hidden={!operation}
      >
        <div className="srun-head">
          <Icon name={over ? "minus-circle" : "refresh"} />
          <h2 id="prog-title">{operation ? (over ? operation.over : operation.title) : ""}</h2>
          <span className="meta" id="prog-sub" role="status" aria-live="polite">
            {operation && (
              <>
                {operation.sub} · <b>{num(works)}</b> {expand ? "works fetched" : "works so far"}
              </>
            )}
          </span>
          <span className="grow" />
          <button
            className="btn btn-sm"
            type="button"
            id="prog-cancel"
            hidden={over}
            onClick={() => void operations.cancel()}
          >
            <Icon name="x" />
            Cancel
          </button>
        </div>
        <ul className="srun-list" id="prog-list" aria-label="Providers">
          {operation?.rows.map((row) => (
            <RowItem key={row.id ?? row.name} row={row} expand={expand ?? false} />
          ))}
        </ul>
      </section>
      <div className="cit-note" id="prog-cancelled" role="status" hidden={!over}>
        <Icon name="minus-circle" />
        <span>
          <b>Cancelled</b> — nothing was recorded. The works already returned were discarded, and
          the library is unchanged.
        </span>
      </div>
      <div className="cit-note is-warn" id="prog-busy" role="alert" hidden={!refused}>
        <Icon name="alert" />
        <span>
          <b>
            {refused && refused.running > 0
              ? `${refused.running} discovery operations are already running (at most ${refused.most} at once).`
              : (refused?.message ?? "")}
          </b>{" "}
          Nothing was started. Cancel one, or wait for one to finish, then try again.
        </span>
      </div>
    </div>
  );
}
