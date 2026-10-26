import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { StatusLabel } from "../../ui/StatusLabel";
import type { ImportState, Report } from "./types";

/** The one summary line of an import, with the number of entries as the denominator. */
export function ImportSummary({
  state,
  writable,
  libraries,
}: {
  state: ImportState;
  writable: number;
  libraries: number;
}) {
  if (state.state === "running") return <>Importing…</>;
  if (state.state === "failed") return <>Import failed</>;
  if (state.state === "idle") {
    return (
      <>
        No file imported yet · <b>{writable}</b> of <b>{libraries}</b> libraries writable
      </>
    );
  }
  const { report } = state;
  return (
    <>
      <b>{report.admitted.length}</b> of <b>{report.entries}</b> admitted ·{" "}
      <b>{report.matched.length}</b> of <b>{report.entries}</b> matched existing ·{" "}
      <b>{report.conflicts.length}</b> of <b>{report.entries}</b> in conflict ·{" "}
      <b>{report.degraded.length}</b> of <b>{report.admitted.length + report.matched.length}</b>{" "}
      degraded
    </>
  );
}

function Group({
  label,
  count,
  children,
}: {
  label: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <details className="report-prov">
      <summary>
        <Icon name="chevron-right" className="twisty" />
        <b>{count}</b> {label}
      </summary>
      {count === 0 ? <p className="meta">None.</p> : <ul>{children}</ul>}
    </details>
  );
}

function Entries({ ids, titles }: { ids: readonly string[]; titles: ReadonlyMap<string, string> }) {
  return ids.map((id) => (
    <li key={id}>
      <span className="mono">{id}</span> {titles.get(id)}
    </li>
  ));
}

export function ImportReport({
  report,
  file,
  titles,
}: {
  report: Report;
  file: string;
  titles: ReadonlyMap<string, string>;
}) {
  return (
    <section className="report" aria-label="Import report">
      <div className="report-head">
        <Icon name="file-text" />
        <b className="mono">{file}</b>
        <span className="meta">{report.format}</span>
        <span className="grow" />
        <StatusLabel tone="on" icon="check">
          Done
        </StatusLabel>
      </div>
      <Group label="admitted" count={report.admitted.length}>
        <Entries ids={report.admitted} titles={titles} />
      </Group>
      <Group label="matched existing" count={report.matched.length}>
        <Entries ids={report.matched} titles={titles} />
      </Group>
      <Group label="degraded: metadata only" count={report.degraded.length}>
        <Entries ids={report.degraded} titles={titles} />
      </Group>
      <Group label="in conflict" count={report.conflicts.length}>
        {report.conflicts.map((conflict) => (
          <li key={conflict.pendingId}>
            <span className="mono">{conflict.pendingId}</span> {conflict.reason}
          </li>
        ))}
      </Group>
      {report.problems.length > 0 && (
        <ul className="report-prov" aria-label="Problems">
          {report.problems.map((problem) => (
            <li key={problem} className="warn">
              <Icon name="alert" />
              {problem}
            </li>
          ))}
        </ul>
      )}
      <p className="report-line">
        <a className="rlink" href={HREF.library}>
          Open in Library
        </a>
      </p>
    </section>
  );
}
