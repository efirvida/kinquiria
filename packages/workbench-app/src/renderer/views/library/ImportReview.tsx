import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { NotYetAvailable, StatusLabel } from "../../ui/StatusLabel";
import { ORDER, OUTCOMES, type Outcome } from "./outcomes";
import type { Task } from "./types";

type Result = NonNullable<Task["result"]>;
type FileRow = Result["files"][number];

const WHAT_HAPPENED: Record<Outcome, string> = {
  identified: "The DOI resolved, so the metadata comes from the publisher’s record.",
  identified_from_header:
    "The metadata comes from the PDF itself. A DOI may have been found and not resolved.",
  ambiguous: "Two records could match. Admission left a pending decision.",
  unidentified: "No DOI or title could be settled. The source holds the file and its name.",
  failed: "The file could not be imported.",
  skipped_known: "Same content hash as an existing source. Nothing was added.",
};

/** "6 files: 3 identified, …; 1 file was not a PDF." — the denominator first, every outcome counted. */
export function summaryLine(result: Result, files: number): string {
  const c = result.counts;
  const parts = [
    `${c.identified} identified`,
    `${c.identified_from_header} from the PDF header`,
    `${c.ambiguous} ${c.ambiguous === 1 ? "needs" : "need"} a decision`,
    `${c.unidentified} kept as file only`,
    `${c.failed} failed`,
    `${c.skipped_known} already in the library`,
  ];
  const skipped =
    result.nonPdf === 0
      ? ""
      : result.nonPdf === 1
        ? "; 1 file was not a PDF"
        : `; ${result.nonPdf} files were not PDFs`;
  const stopped = result.cancelled ? " The import was stopped early; what was imported stays." : "";
  return `${files} ${files === 1 ? "file" : "files"}: ${parts.join(", ")}${skipped}.${stopped}`;
}

function Action({
  file,
  libraryId,
  onOpen,
  onRetry,
}: {
  file: FileRow;
  libraryId: string | undefined;
  onOpen(ref: string): void;
  onRetry(): void;
}) {
  const ref =
    file.sourceId !== undefined && libraryId !== undefined
      ? `${libraryId}:${file.sourceId}`
      : undefined;
  const link =
    ref === undefined ? null : (
      <a
        href={HREF.library}
        onClick={(event) => {
          event.preventDefault();
          onOpen(ref);
        }}
      >
        {ref}
      </a>
    );
  switch (file.status) {
    case "identified":
    case "skipped_known":
      return link;
    case "identified_from_header":
      return (
        <div className="act">
          {link}
          <button className="btn btn-sm" type="button" disabled>
            Check metadata
          </button>
          <NotYetAvailable />
        </div>
      );
    case "ambiguous":
      return (
        <div className="act">
          <button className="btn btn-sm" type="button" disabled>
            Choose a candidate…
          </button>
          <NotYetAvailable />
        </div>
      );
    case "unidentified":
      return (
        <div className="act">
          {link}
          <div className="id-field">
            <label className="sr-only" htmlFor={`ident-${file.path}`}>
              DOI or title for {file.path}
            </label>
            <input
              className="input"
              id={`ident-${file.path}`}
              type="text"
              placeholder="DOI or title"
              disabled
            />
          </div>
          <NotYetAvailable />
        </div>
      );
    case "failed":
      return (
        <button className="btn btn-sm" type="button" onClick={onRetry}>
          <Icon name="refresh" />
          Retry
        </button>
      );
  }
}

export function ImportReview({
  result,
  libraryId,
  filter,
  onFilter,
  onOpen,
  onRetry,
}: {
  result: Result;
  libraryId: string | undefined;
  filter: Outcome | "all";
  onFilter(filter: Outcome | "all"): void;
  onOpen(ref: string): void;
  onRetry(): void;
}) {
  const shown =
    filter === "all" ? result.files : result.files.filter((file) => file.status === filter);
  return (
    <section className="card stage" aria-labelledby="review-title">
      <div className="stage-head">
        <span className="stage-num" aria-hidden="true">
          3
        </span>
        <h2 id="review-title">Review</h2>
        <span className="meta tnum">
          Showing {shown.length} of {result.files.length} files
        </span>
      </div>
      <p className="summary" data-testid="summary">
        {summaryLine(result, result.files.length)}
      </p>
      <fieldset className="filters">
        <legend className="sr-only">Filter by outcome</legend>
        <button
          className="chip"
          type="button"
          aria-pressed={filter === "all"}
          onClick={() => onFilter("all")}
        >
          All <b>{result.files.length}</b>
        </button>
        {ORDER.filter((outcome) => result.counts[outcome] > 0).map((outcome) => (
          <button
            className={`chip${outcome === "ambiguous" ? " chip-inconclusive" : outcome === "failed" ? " chip-refuted" : ""}`}
            type="button"
            key={outcome}
            aria-pressed={filter === outcome}
            onClick={() => onFilter(outcome)}
          >
            <Icon name={OUTCOMES[outcome].icon} />
            {OUTCOMES[outcome].words} <b>{result.counts[outcome]}</b>
          </button>
        ))}
      </fieldset>
      <div className="tbl">
        <table className="table rev" aria-label="One row per file">
          <colgroup>
            <col className="col-file" />
            <col className="col-outcome" />
            <col />
            <col className="col-act" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">File</th>
              <th scope="col">Outcome</th>
              <th scope="col">What happened</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((file) => (
              <tr key={file.path} data-outcome={file.status}>
                <td>
                  <span className="file">
                    <code>{file.path}</code>
                  </span>
                </td>
                <td>
                  <StatusLabel tone={OUTCOMES[file.status].tone} icon={OUTCOMES[file.status].icon}>
                    {OUTCOMES[file.status].words}
                  </StatusLabel>
                </td>
                <td className="why">
                  {WHAT_HAPPENED[file.status]}
                  {file.reason !== "" && (
                    <>
                      {" "}
                      <b>Reason:</b> {file.reason}
                    </>
                  )}
                </td>
                <td>
                  <Action file={file} libraryId={libraryId} onOpen={onOpen} onRetry={onRetry} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
