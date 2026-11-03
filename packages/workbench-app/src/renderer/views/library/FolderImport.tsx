import { Icon, type IconName } from "../../ui/Icon";
import { StatusLabel, type Tone } from "../../ui/StatusLabel";
import { unavailable } from "../../ui/Unavailable";
import { ORDER, OUTCOMES, progressLine } from "./outcomes";
import { type Location, nameOf, type Task } from "./types";

export interface Preview {
  pdfs: number;
  nonPdf: number;
  alreadyKnown: number;
}

export function FolderImport({
  folder,
  canChoose,
  destinationNote,
  destinations,
  destination,
  preview,
  previewError,
  startError,
  busy,
  onFolder,
  onChoose,
  onDestination,
  onStart,
}: {
  folder: string;
  /** Only Electron can show a native dialog. */
  canChoose: boolean;
  destinationNote: string;
  destinations: readonly Location[];
  destination: string;
  preview: Preview | undefined;
  previewError: string | undefined;
  startError: string | undefined;
  busy: boolean;
  onFolder(value: string): void;
  onChoose(): void;
  onDestination(id: string): void;
  onStart(): void;
}) {
  const where = folder.trim() === "" ? "the folder" : `${folder.trim().replace(/\/$/, "")}/`;
  return (
    <section className="card stage" aria-labelledby="setup-title">
      <div className="stage-head">
        <span className="stage-num" aria-hidden="true">
          1
        </span>
        <h2 id="setup-title">Setup</h2>
      </div>
      <dl className="form-grid">
        <dt id="folder-label">Folder</dt>
        <dd>
          <div className="row">
            <input
              className="input"
              id="folder"
              type="text"
              aria-labelledby="folder-label"
              placeholder="papers/"
              value={folder}
              readOnly={canChoose}
              onChange={(event) => onFolder(event.target.value)}
            />
            <button
              className="btn"
              type="button"
              onClick={canChoose ? onChoose : undefined}
              {...(canChoose
                ? {}
                : unavailable("The native folder chooser is unavailable in this environment"))}
            >
              <Icon name="folder-open" />
              Choose folder…
            </button>
          </div>
          <p className="note">
            <Icon name="info" />
            <span>Subfolders are included. Symbolic links are not followed.</span>
          </p>
        </dd>
        <dt id="dest-label">Destination library</dt>
        <dd>
          <div className="row">
            <select
              className="select"
              id="dest"
              aria-labelledby="dest-label"
              value={destination}
              onChange={(event) => onDestination(event.target.value)}
            >
              {destinations.map((location) => (
                <option key={location.id} value={location.id}>
                  {nameOf(location)}
                </option>
              ))}
            </select>
            <span className="meta">first writable library in the path</span>
          </div>
          <p className="note">
            <Icon name="info" />
            <span>{destinationNote}</span>
          </p>
        </dd>
        <dt id="doi-label">Look up DOIs online</dt>
        <dd>
          <div className="row">
            <button
              className="switch"
              type="button"
              role="switch"
              aria-checked="false"
              aria-labelledby="doi-label"
              {...unavailable("Look up DOIs online needs a network grant, and this build has none")}
            />
            <StatusLabel tone="off" icon="link-off">
              Off
            </StatusLabel>
            <span className="chip">
              <Icon name="lock" />
              Needs a network grant
            </span>
          </div>
          <p className="note">
            <Icon name="info" />
            <span>
              While this is off, a DOI found in a PDF is kept and not resolved. The file is then{" "}
              <i>From PDF header</i> or <i>Kept as file only</i>, and the reason says why.
            </span>
          </p>
        </dd>
      </dl>
      {previewError !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {previewError}
        </p>
      )}
      {preview !== undefined && previewError === undefined && (
        <p className="precount" data-testid="precount">
          <span>
            <b>{preview.pdfs}</b> {preview.pdfs === 1 ? "PDF" : "PDFs"} found in{" "}
            <code>{where}</code> and its subfolders
          </span>
          <span>
            <b>{preview.alreadyKnown}</b> already in the library, by content hash
          </span>
          <span>
            <b>{preview.nonPdf}</b> other{" "}
            {preview.nonPdf === 1 ? "file is not a PDF" : "files are not PDFs"} and{" "}
            {preview.nonPdf === 1 ? "is" : "are"} skipped
          </span>
        </p>
      )}
      {startError !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {startError}
        </p>
      )}
      <div className="stage-actions">
        <button
          className="btn btn-primary"
          type="button"
          disabled={busy || folder.trim() === "" || destination === ""}
          onClick={onStart}
        >
          <Icon name="arrow-right" />
          Start import
        </button>
      </div>
    </section>
  );
}

const STATE_WORDS: Record<Task["state"], string> = {
  queued: "Waiting to start",
  running: "Running in the background",
  done: "Done",
  failed: "Stopped with an error",
  cancelled: "Cancelled",
};

const STATE_TONE: Record<Task["state"], Tone> = {
  queued: "on",
  running: "on",
  done: "on",
  failed: "error",
  cancelled: "off",
};
const STATE_ICON: Record<Task["state"], IconName> = {
  queued: "clock",
  running: "clock",
  done: "check-circle",
  failed: "x-circle",
  cancelled: "minus-circle",
};

export function ImportProgress({
  task,
  onCancel,
  onResume,
  canResume,
}: {
  task: Task;
  onCancel(): void;
  onResume(): void;
  canResume: boolean;
}) {
  const progress = task.progress;
  const total = progress?.total ?? 0;
  const done = progress?.done ?? 0;
  const active = task.state === "queued" || task.state === "running";
  const counts = task.result?.counts ?? progress?.counts;
  const fileCount = progressLine(task.state, progress);
  const current = active ? progress?.current : undefined;
  const folder = task.folder.endsWith("/") ? task.folder : `${task.folder}/`;
  return (
    <section className="card stage" aria-labelledby="progress-title">
      <div className="stage-head">
        <span className="stage-num" aria-hidden="true">
          2
        </span>
        <h2 id="progress-title">Progress</h2>
        <span className="meta">
          <StatusLabel tone={STATE_TONE[task.state]} icon={STATE_ICON[task.state]}>
            {STATE_WORDS[task.state]}
          </StatusLabel>
        </span>
      </div>
      <div className="prog-top">
        <b data-testid="file-count">{fileCount}</b>
        <span className="meta">{total > 0 ? `${Math.round((done / total) * 100)} %` : ""}</span>
      </div>
      <span
        className="progress"
        role="progressbar"
        aria-label={`Importing ${folder}`}
        aria-valuemin={0}
        aria-valuemax={Math.max(total, 1)}
        aria-valuenow={done}
        aria-valuetext={fileCount}
      >
        <span style={{ width: `${total > 0 ? Math.round((done / total) * 100) : 0}%` }} />
      </span>
      {current !== undefined && (
        <p className="current-file">
          <Icon name="file-text" />
          <span>Reading</span>
          <code>{current.path}</code>
        </p>
      )}
      {task.error !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {task.error}
        </p>
      )}
      <dl className="counts" aria-label="Running counts">
        {ORDER.map((outcome) => (
          <div key={outcome}>
            <dt>
              <StatusLabel tone={OUTCOMES[outcome].tone} icon={OUTCOMES[outcome].icon}>
                {OUTCOMES[outcome].words}
              </StatusLabel>
            </dt>
            <dd>{counts?.[outcome] ?? 0}</dd>
          </div>
        ))}
      </dl>
      {active ? (
        <div className="stage-actions">
          <button className="btn" type="button" disabled>
            <Icon name="refresh" />
            Resume
          </button>
          <button className="btn" type="button" onClick={onCancel}>
            <Icon name="x" />
            Cancel
          </button>
        </div>
      ) : null}
      <p className="note">
        <Icon name="info" />
        <span>
          <b>Cancel</b> stops after the current file. What was imported stays, because records are
          append-only. <b>Resume</b> runs the import again: files already imported come back as{" "}
          <i>Already in the library</i>, so nothing is duplicated. The task lives in the server, so
          reloading the window keeps it.
        </span>
      </p>
      {!active && (
        <>
          <p className="meta" id="progress-done-label">
            When the import is finished
          </p>
          {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div with role=group; a fieldset would restyle it */}
          <div
            className="stage-actions"
            id="progress-done-actions"
            role="group"
            aria-labelledby="progress-done-label"
          >
            <button
              className="btn"
              type="button"
              disabled={task.state === "done" || !canResume}
              title={task.state === "done" ? "The import is finished" : undefined}
              onClick={onResume}
            >
              <Icon name="refresh" />
              Resume
            </button>
            <button className="btn" type="button" disabled title="The import is finished">
              <Icon name="x" />
              Cancel
            </button>
          </div>
        </>
      )}
    </section>
  );
}
