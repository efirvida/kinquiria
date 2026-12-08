import { Icon } from "../../ui/Icon";
import { relativeTime } from "../../ui/relativeTime";
import { unavailable } from "../../ui/Unavailable";
import type { Report } from "./types";

export function ImportReport({ report, file, ts }: { report: Report; file: string; ts: string }) {
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: retain the mockup's labelled report div
    <div className="report" aria-label="Import report">
      <div className="report-head">
        <Icon name="file-text" />
        <b className="mono">{file.split(/[/\\]/).at(-1)}</b>
        <span className="meta">imported {relativeTime(ts)}</span>
        <span className="grow" />
        <span className="st st-sm is-on">
          <Icon name="check" />
          Done
        </span>
      </div>
      <p className="report-line">
        <span className="rp">
          <b>{report.entries}</b> entries
        </span>{" "}
        ·{" "}
        <span className="rp">
          <b>{report.admitted.length}</b> admitted
        </span>{" "}
        ·{" "}
        <span className="rp">
          <b>{report.matched.length}</b> matched existing
        </span>{" "}
        ·{" "}
        <span className="rp">
          <b>{report.conflicts.length}</b> in conflict (
          <a
            className="rlink"
            role="link"
            tabIndex={0}
            {...unavailable("Conflict review has no view yet")}
          >
            review
          </a>
          )
        </span>{" "}
        ·{" "}
        <span className="rp">
          <b>{report.degraded.length}</b> degraded: metadata only
        </span>
      </p>
      <details className="report-prov">
        <summary>
          <Icon name="chevron-right" className="twisty" />
          Providers: not available — this import report has no provider coverage data
        </summary>
        <ul>
          <li>Provider coverage is not available from the file import method.</li>
          {report.problems.map((problem) => (
            <li key={problem} className="warn">
              <Icon name="alert" />
              {problem}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
