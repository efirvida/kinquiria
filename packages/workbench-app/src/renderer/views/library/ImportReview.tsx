import { type ReactNode, useState } from "react";
import { useBridge, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { StatusLabel } from "../../ui/StatusLabel";
import { unavailable } from "../../ui/Unavailable";
import { IdentifyFile, useDecision } from "./IdentifyFile";
import { type Decision, ORDER, OUTCOMES, type Outcome, when, whoIs } from "./outcomes";
import { TypedChip } from "./TypedChip";
import type { Task } from "./types";

type Result = NonNullable<Task["result"]>;
type FileRow = Result["files"][number];

/** The sentences of folder-import.html under each outcome (`.cell-meta`). */
const WHAT_HAPPENED: Record<Outcome, string> = {
  identified: "The DOI resolved, so the metadata comes from the publisher’s record.",
  identified_from_header:
    "The metadata comes from the PDF itself. A DOI was found but not resolved: online lookup is off.",
  ambiguous: "Two records could match. Admission left a pending decision.",
  unidentified:
    "No DOI or title could be read from the file. The source holds the file and its name.",
  failed: "",
  skipped_known: "Same content hash as an existing source. Nothing was added.",
};

const WAITING =
  "This file waits in Documents to review: its DOI or title is typed there, and nothing enters a library until you add it.";

const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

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

function SourceLink({ reference, onOpen }: { reference: string; onOpen(ref: string): void }) {
  return (
    <a
      href={HREF.library}
      onClick={(event) => {
        event.preventDefault();
        onOpen(reference);
      }}
    >
      {reference}
    </a>
  );
}

/** The chevron that opens or closes the detail row of a file (folder-import.html `aria-controls` toggle). */
function Toggle({
  label,
  controls,
  open,
  onToggle,
}: {
  label: string;
  controls: string;
  open: boolean;
  onToggle(): void;
}) {
  return (
    <button
      className="btn btn-ghost btn-icon btn-sm"
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      aria-label={label}
      onClick={onToggle}
    >
      <Icon name={open ? "chevron-down" : "chevron-right"} />
    </button>
  );
}

/** The File, Outcome and Action cells of one row: `.cell-title` over `.cell-meta`, as the mockup draws them. */
function FileCells({
  file,
  status,
  meta,
  toggle,
  typed,
  action,
}: {
  file: FileRow;
  status: Outcome;
  meta: ReactNode;
  toggle?: ReactNode;
  typed?: ReactNode;
  action: ReactNode;
}) {
  return (
    <>
      <td>
        <span className="file">
          {toggle}
          <span className="cell-title" title={file.path}>
            {file.path}
          </span>
        </span>
        <span className="cell-meta" title={typeof meta === "string" ? meta : undefined}>
          {meta}
        </span>
        {typed}
      </td>
      <td>
        <StatusLabel tone={OUTCOMES[status].tone} icon={OUTCOMES[status].icon}>
          {OUTCOMES[status].words}
        </StatusLabel>
      </td>
      <td>{action}</td>
    </>
  );
}

function CandidateRows({
  file,
  folder,
  libraryId,
  index,
  onOpen,
}: {
  file: FileRow;
  /** The folder as given to `import.folder.start`: a decision names the file by it. */
  folder: string;
  libraryId: string | undefined;
  index: number;
  onOpen(ref: string): void;
}) {
  const bridge = useBridge();
  const [open, setOpen] = useState(true);
  const [kept, setKept] = useState<string>();
  const found = useRequest(
    "import.folder.candidates",
    libraryId !== undefined && file.pendingId !== undefined
      ? { libraryId, pendingId: file.pendingId }
      : null,
  );
  const { busy, refusal, decide } = useDecision(() => found.reload());
  const candidates = found.data?.candidates ?? [];
  const decision = found.data?.decision;
  const name = baseName(file.path);
  const detail = `detail-${index}`;
  const act = (send: () => Promise<Decision>) =>
    decide(send).then((done) => {
      if (done?.accepted && done.sourceId !== undefined) setKept(done.sourceId);
    });
  const keptRef = decision?.kind === "keep-as-new" ? decision.sourceId : kept;
  const status: Outcome = decision === undefined ? "ambiguous" : "identified";
  const who = decision === undefined ? "" : whoIs(decision.actor);
  const picked =
    decision?.kind === "pick-candidate"
      ? candidates.findIndex((c) => c.sourceId === decision.sourceId)
      : -1;
  return (
    <>
      <tr data-outcome={status}>
        <FileCells
          file={file}
          status={status}
          meta={WHAT_HAPPENED.ambiguous}
          toggle={
            <Toggle
              label={`Candidates for ${name}`}
              controls={detail}
              open={open}
              onToggle={() => setOpen(!open)}
            />
          }
          action={
            decision === undefined ? (
              <span className="meta">
                {found.data === undefined
                  ? (found.error ?? "Loading the candidates")
                  : `${candidates.length} ${candidates.length === 1 ? "candidate" : "candidates"}, below`}
              </span>
            ) : keptRef !== undefined && libraryId !== undefined ? (
              <SourceLink reference={`${libraryId}:${keptRef}`} onOpen={onOpen} />
            ) : (
              <span className="meta" title={when(decision.ts)}>
                Decided by {who}
              </span>
            )
          }
        />
      </tr>
      <tr className="is-expand" id={detail} hidden={!open}>
        <td className="detail-cell" colSpan={3}>
          <b>
            Candidates for <code>{name}</code>
          </b>
          <ul className="cands" aria-label="Candidates">
            {candidates.map((candidate) => (
              <li className="cand" key={candidate.sourceId}>
                <div>
                  <div className="cand-title">{candidate.title}</div>
                  <div className="cand-meta">
                    {[
                      candidate.authors[0] === undefined
                        ? undefined
                        : `${candidate.authors[0]}${candidate.authors.length > 1 ? " et al." : ""}`,
                      candidate.year,
                    ]
                      .filter((part) => part !== undefined && part !== "")
                      .join(" · ")}
                    {candidate.doi !== undefined && (
                      <>
                        {" · "}
                        <code>{candidate.doi}</code>
                      </>
                    )}
                  </div>
                </div>
                <button
                  className="btn btn-sm cand-pick"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    libraryId !== undefined &&
                    file.pendingId !== undefined &&
                    void act(() =>
                      bridge.request("import.folder.pick", {
                        libraryId,
                        folder: folder,
                        path: file.path,
                        pendingId: file.pendingId ?? "",
                        sourceId: candidate.sourceId,
                      }),
                    )
                  }
                >
                  Use this candidate
                </button>
              </li>
            ))}
          </ul>
          <div className="detail-actions">
            <button
              className="btn btn-sm"
              type="button"
              disabled={busy}
              onClick={() =>
                libraryId !== undefined &&
                file.pendingId !== undefined &&
                void act(() =>
                  bridge.request("import.folder.keepAsNew", {
                    libraryId,
                    folder: folder,
                    path: file.path,
                    pendingId: file.pendingId ?? "",
                  }),
                )
              }
            >
              Keep as a new source
            </button>
          </div>
          <div className="decision" role="status" aria-live="polite">
            {decision !== undefined && refusal === undefined && (
              <div className="notice">
                <Icon name="check-circle" />
                <span>
                  Decided by {who} · {when(decision.ts)}:{" "}
                  {decision.kind === "keep-as-new"
                    ? "kept as a new source."
                    : `candidate ${picked + 1}, “${candidates[picked]?.title ?? ""}”.`}
                </span>
              </div>
            )}
            {refusal !== undefined && (
              <div className="notice is-error">
                <Icon name="alert" />
                <span>
                  {decision !== undefined && /already decided/i.test(refusal)
                    ? `Already decided by ${who} on ${when(decision.ts)}. The choice cannot be changed here.`
                    : refusal}
                </span>
              </div>
            )}
          </div>
        </td>
      </tr>
    </>
  );
}

/** A file kept as file only. With a source, a person types its DOI or title (and the typed mark shows); without one, the file waits in the inbox. */
function KeptRows({
  file,
  libraryId,
  index,
  onOpen,
}: {
  file: FileRow;
  libraryId: string | undefined;
  index: number;
  onOpen(ref: string): void;
}) {
  const [open, setOpen] = useState(true);
  const reference =
    file.sourceId !== undefined && libraryId !== undefined
      ? `${libraryId}:${file.sourceId}`
      : undefined;
  const source = useRequest(
    "library.source",
    reference === undefined ? null : { qualifiedRef: reference },
  );
  const typed = source.data?.metadata.typed;
  const name = baseName(file.path);
  const detail = `detail-${index}`;
  const link =
    reference === undefined ? null : <SourceLink reference={reference} onOpen={onOpen} />;
  const metadata = source.data?.metadata;
  const field = typed?.fields.includes("doi") ? "DOI" : "Title";
  const shown = typed?.fields.includes("doi") ? metadata?.doi : metadata?.title;
  const words =
    typed === undefined || metadata === undefined ? (
      WHAT_HAPPENED.unidentified
    ) : (
      <>
        Typed by {whoIs(typed.actor)}:{" "}
        {typed.fields.includes("doi") ? (
          <>
            DOI <code>{metadata.doi}</code>
          </>
        ) : (
          <>title “{metadata.title}”</>
        )}
        . Nothing was looked up.
      </>
    );
  return (
    <>
      <tr data-outcome="unidentified">
        <FileCells
          file={file}
          status="unidentified"
          meta={words}
          toggle={
            typed === undefined ? undefined : (
              <Toggle
                label={`Typed identification of ${name}`}
                controls={detail}
                open={open}
                onToggle={() => setOpen(!open)}
              />
            )
          }
          typed={
            typed === undefined ? undefined : (
              <div className="typed-line">
                <TypedChip typed={typed} suffix=" · not resolved" />
              </div>
            )
          }
          action={
            reference !== undefined && libraryId !== undefined ? (
              <IdentifyFile
                libraryId={libraryId}
                path={file.path}
                sourceId={file.sourceId ?? ""}
                typed={typed}
                link={link}
                onDecided={() => source.reload()}
              />
            ) : (
              <>
                <div className="rev-acts">
                  <div className="id-field">
                    <label className="sr-only" htmlFor={`ident-${file.path}`}>
                      DOI or title for {name}
                    </label>
                    <input
                      className="input"
                      id={`ident-${file.path}`}
                      type="text"
                      placeholder="DOI or title"
                      disabled
                    />
                    <button className="btn btn-sm" type="button" {...unavailable("Identify")}>
                      Identify
                    </button>
                  </div>
                </div>
                <p className="meta" title={WAITING}>
                  Waits in Documents to review.
                </p>
              </>
            )
          }
        />
      </tr>
      {typed !== undefined && metadata !== undefined && (
        <tr className="is-expand" id={detail} hidden={!open}>
          <td className="detail-cell" colSpan={3}>
            <b>
              Typed identification of <code>{name}</code>
            </b>
            <dl className="typed-dl">
              <dt>{field}</dt>
              <dd>{field === "DOI" ? <code>{shown}</code> : shown}</dd>
              <dt>Typed by</dt>
              <dd>
                {whoIs(typed.actor) === "you" ? "You" : typed.actor} · {when(typed.ts)}
              </dd>
              <dt>Status</dt>
              <dd>
                <TypedChip typed={typed} suffix=" · not resolved" />
              </dd>
            </dl>
            <p className="meta">
              What you typed is kept as written. It was not checked against any record, so the
              metadata of this source is only the file name.
            </p>
          </td>
        </tr>
      )}
    </>
  );
}

function PlainRow({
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
  const reference =
    file.sourceId !== undefined && libraryId !== undefined
      ? `${libraryId}:${file.sourceId}`
      : undefined;
  const link =
    reference === undefined ? null : <SourceLink reference={reference} onOpen={onOpen} />;
  const status = file.status;
  const action =
    status === "failed" ? (
      <button className="btn btn-sm" type="button" onClick={onRetry}>
        <Icon name="refresh" />
        Retry
      </button>
    ) : status === "identified_from_header" ? (
      <div className="rev-acts">
        {link}
        <button className="btn btn-sm" type="button" {...unavailable("Check metadata")}>
          Check metadata
        </button>
      </div>
    ) : (
      link
    );
  return (
    <tr data-outcome={status}>
      <FileCells
        file={file}
        status={status}
        meta={
          status === "failed" ? (
            <>
              <b>Reason:</b> {file.reason}
            </>
          ) : (
            WHAT_HAPPENED[status]
          )
        }
        action={action}
      />
    </tr>
  );
}

export function ImportReview({
  result,
  folder,
  libraryId,
  filter,
  onFilter,
  onOpen,
  onRetry,
}: {
  result: Result;
  folder: string;
  libraryId: string | undefined;
  filter: Outcome | "all";
  onFilter(filter: Outcome | "all"): void;
  onOpen(ref: string): void;
  onRetry(): void;
}) {
  const shown =
    filter === "all" ? result.files : result.files.filter((file) => file.status === filter);
  const summary = summaryLine(result, result.files.length);
  const colon = summary.indexOf(":") + 1;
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
        <b>{summary.slice(0, colon)}</b>
        {summary.slice(colon)}
      </p>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div with role=group; a fieldset would restyle it */}
      <div className="filters" role="group" aria-label="Filter by outcome">
        <button
          className="chip"
          type="button"
          aria-pressed={filter === "all"}
          onClick={() => onFilter("all")}
        >
          All <b>{result.files.length}</b>
        </button>
        {ORDER.map((outcome) => (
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
      </div>
      <div className="tbl">
        <table className="table is-two-line rev" aria-label="One row per file">
          <colgroup>
            <col />
            <col style={{ width: 160 }} />
            <col style={{ width: 236 }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">File</th>
              <th scope="col">Outcome</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((file, index) =>
              file.status === "ambiguous" ? (
                <CandidateRows
                  key={file.path}
                  file={file}
                  folder={folder}
                  libraryId={libraryId}
                  index={index}
                  onOpen={onOpen}
                />
              ) : file.status === "unidentified" ? (
                <KeptRows
                  key={file.path}
                  file={file}
                  libraryId={libraryId}
                  index={index}
                  onOpen={onOpen}
                />
              ) : (
                <PlainRow
                  key={file.path}
                  file={file}
                  libraryId={libraryId}
                  onOpen={onOpen}
                  onRetry={onRetry}
                />
              ),
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
