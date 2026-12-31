import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, memo, useId, useRef, useState } from "react";
import { messageOf, refusalOf, useBridge } from "../../bridge/bridge";
import { readerHref } from "../../pdf/target";
import { goReference, HREF } from "../../route";
import { Failure } from "../../ui/Failure";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { rowTo } from "../../ui/roving";
import { StatusLabel } from "../../ui/StatusLabel";
import { useShortPath } from "../../ui/useShortPath";
import { libraryNameIn } from "./AddToLibrary";
import { FolderField } from "./FolderField";
import {
  type FileGroup,
  type FileRow,
  groupCounts,
  identification,
  whyNotRead,
} from "./folder-import";
import { InboxDialogs, type InboxState, SameIdentifier, WorksFound } from "./ImportsInbox";
import { DockScroll } from "./LibraryDock";
import { fileName } from "./library-import";
import { inboxReaderTarget } from "./library-remove";
import type { Location, Task } from "./types";
import type { FolderImportState } from "./useFolderImport";

const folderOf = (task: Task) => (task.folder.endsWith("/") ? task.folder : `${task.folder}/`);

/** Import a folder of PDFs (folder-import.html): one stage at a time. */
export function ImportMain({
  state,
  inbox,
  path,
}: {
  state: FolderImportState;
  inbox: InboxState;
  path: readonly Location[];
}) {
  const { t } = useLingui();
  return (
    <>
      <header className="imp-head">
        <h1>
          <Trans>Import a folder of PDFs</Trans>
        </h1>
      </header>
      {state.stage === "setup" ? (
        <Setup state={state} />
      ) : state.stage === "progress" ? (
        <>
          <Progress state={state} />
          {state.rows.length > 0 && (
            <section className="lb-stage is-wide" id="stage-review" aria-label={t`Result`}>
              <Files rows={state.rows} selected={state.selected} select={state.select} />
            </section>
          )}
        </>
      ) : (
        <Result state={state} />
      )}
      <InboxDialogs inbox={inbox} path={path} />
    </>
  );
}

const Problem = ({ text }: { text: string | undefined }) =>
  text === undefined ? null : <Failure>{text}</Failure>;

function Setup({ state }: { state: FolderImportState }) {
  const { t } = useLingui();
  const { preview, error, folder } = state;
  return (
    <section className="lb-stage" id="stage-setup" aria-label={t`Folder to import`}>
      <div className="lb-field">
        <span id="folder-label">
          <Trans>Folder</Trans>
        </span>
        <FolderField
          key={folder}
          id="folder"
          value={folder}
          empty={t`No folder chosen`}
          asked={state.asked}
          onChange={state.setFolder}
        />
      </div>
      {preview !== undefined && error === undefined && (
        <p className="lb-count">
          <b>{t`${plural(preview.pdfs, { one: "# PDF", other: "# PDFs" })}`}</b>{" "}
          {t`found, subfolders included.`}
          {preview.alreadyKnown > 0 &&
            ` ${t`${plural(preview.alreadyKnown, { one: "# is already in a library.", other: "# are already in a library." })}`}`}
          {preview.nonPdf > 0 &&
            ` ${t`${plural(preview.nonPdf, { one: "# other file is not a PDF and stays out.", other: "# other files are not PDFs and stay out." })}`}`}
        </p>
      )}
      <p className="muted" id="setup-note">
        <Trans>
          The documents wait in Documents to review, where you choose a library for each. The PDFs
          in your folder are not moved or changed.
        </Trans>
      </p>
      {preview?.online === false && (
        <p className="lb-warn" id="setup-offline">
          <Icon name="alert" />
          <Trans>
            The network is off for this project: what the files say is kept, and nothing is looked
            up. You can complete them later.
          </Trans>
        </p>
      )}
      <Problem text={error} />
      <div className="lb-acts">
        <button
          className="btn btn-primary"
          type="button"
          id="import-start"
          disabled={preview === undefined || preview.pdfs === 0 || error !== undefined}
          onClick={state.start}
        >
          <Trans>Start import</Trans>
        </button>
      </div>
    </section>
  );
}

function Progress({ state }: { state: FolderImportState }) {
  const { t } = useLingui();
  const { task } = state;
  if (task === undefined) return null;
  const { progress } = task;
  const total = progress?.total ?? 0;
  const done = progress?.done ?? 0;
  const stopped = task.state === "cancelled" || task.state === "failed";
  const index = stopped ? done : (progress?.current?.index ?? Math.min(done + 1, total));
  const title =
    progress === undefined && !stopped
      ? t`Waiting to start`
      : stopped
        ? t`Stopped after file ${index} of ${total}`
        : t`File ${index} of ${total}`;
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  const folder = folderOf(task);
  const counts = progress?.counts;
  const parts: string[] = [];
  if (counts !== undefined) {
    const incomplete = counts.identified_from_header + counts.unidentified;
    if (counts.identified > 0)
      parts.push(t`${plural(counts.identified, { one: "# ready", other: "# ready" })}`);
    if (incomplete > 0)
      parts.push(t`${plural(incomplete, { one: "# incomplete", other: "# incomplete" })}`);
    if (counts.failed > 0)
      parts.push(t`${plural(counts.failed, { one: "# not read", other: "# not read" })}`);
    if (counts.skipped_known > 0)
      parts.push(
        t`${plural(counts.skipped_known, { one: "# already in a library", other: "# already in a library" })}`,
      );
  }
  return (
    <section className="lb-stage" id="stage-progress" aria-label={t`Progress`}>
      <div className="prog-top">
        <b id="prog-title">{title}</b>
        <span className="meta">{total > 0 && `${percent} %`}</span>
      </div>
      <span
        className="progress"
        role="progressbar"
        aria-label={t`Importing ${folder}`}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={index}
        aria-valuetext={title}
      >
        <span style={{ width: `${percent}%` }} />
      </span>
      {!stopped && progress?.current !== undefined && (
        <p className="current-file" id="prog-file">
          <Icon name="file-text" />
          <span>
            <Trans>Reading</Trans>
          </span>
          <span className="trunc">{progress.current.path}</span>
        </p>
      )}
      <Problem text={task.error ?? state.error} />
      <p className="muted" id="prog-note">
        {stopped ? (
          t`What was read stays. Going on starts at file ${Math.min(done + 1, total)}, and nothing is added twice.`
        ) : (
          <>
            {parts.length > 0 && `${parts.join(", ")}. `}
            <Trans>
              You can leave this page: it goes on, and <b>For you</b> shows how far it is.
            </Trans>
          </>
        )}
      </p>
      <div className="lb-acts">
        {stopped ? (
          <button
            className="btn btn-primary"
            type="button"
            id="import-resume"
            onClick={state.again}
          >
            <Trans>Go on</Trans>
          </button>
        ) : (
          <button className="btn" type="button" id="import-cancel" onClick={state.stop}>
            <Trans>Stop</Trans>
          </button>
        )}
        <a className="btn" href={HREF.imports}>
          <Trans>See the documents so far</Trans>
        </a>
      </div>
    </section>
  );
}

/** One row per file, and the groups that filter them; the same while the folder is read and when it is done. */
const Files = memo(function Files({
  rows,
  selected,
  select,
}: Pick<FolderImportState, "rows" | "selected" | "select">) {
  const { t } = useLingui();
  const [group, setGroup] = useState<FileGroup | "">("");
  const body = useRef<HTMLTableSectionElement>(null);
  const counts = groupCounts(rows);
  const shown = rows.filter((row) => group === "" || row.group === group);
  const groups = [
    ["", t`All`, rows.length],
    ["ready", t`Ready`, counts.ready],
    ["confirm", t`To confirm`, counts.confirm],
    ["incomplete", t`Incomplete`, counts.incomplete],
    ["failed", t`Not read`, counts.failed],
    ["known", t`Already in a library`, counts.known],
  ] as const;
  const onKeyDown = (event: KeyboardEvent) => {
    const at = shown.findIndex((row) => row.file.path === selected?.file.path);
    const next = rowTo(event.key, at, shown.length);
    const row = next === undefined ? undefined : shown[next];
    if (row === undefined || next === undefined) return;
    event.preventDefault();
    select(row.file.path);
    body.current?.rows[next]?.focus();
  };
  return (
    <>
      <div className="toolbar lb-flat" role="toolbar" aria-label={t`Files`}>
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div (folder-import.html) */}
        <div className="seg" role="group" aria-label={t`Show`}>
          {groups.map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              aria-pressed={group === id}
              onClick={() => {
                setGroup(id);
                const first = rows.find((row) => id === "" || row.group === id);
                select(first?.file.path);
              }}
            >
              {label} <span className="tnum">{count}</span>
            </button>
          ))}
        </div>
      </div>
      <table
        className="table is-two-line rev"
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws the table as a grid whose rows are selected with the keys
        role="grid"
        aria-label={t`One row per file`}
      >
        <colgroup>
          <col />
          <col style={{ width: 180 }} />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">{t`File`}</th>
            <th scope="col">{t`Result`}</th>
          </tr>
        </thead>
        <tbody ref={body} onKeyDown={onKeyDown}>
          {shown.map((row, index) => {
            const isSelected = row.file.path === selected?.file.path;
            return (
              <tr
                key={row.file.path}
                aria-selected={isSelected}
                tabIndex={isSelected || (selected === undefined && index === 0) ? 0 : -1}
                onClick={() => select(row.file.path)}
                onFocus={() => select(row.file.path)}
              >
                <td>
                  <span className="cell-title" title={row.file.path}>
                    {row.file.path}
                  </span>
                  <span className="cell-meta" title={row.meta}>
                    {row.meta}
                  </span>
                </td>
                <td>
                  <StatusLabel tone={row.tone} icon={row.icon}>
                    {row.label}
                  </StatusLabel>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
});

function Result({ state }: { state: FolderImportState }) {
  const { t } = useLingui();
  const waiting = state.rows.filter((row) => row.document !== undefined).length;
  const { leftOut = [], nonPdf = 0 } = state.task?.result ?? {};
  return (
    <section className="lb-stage is-wide" id="stage-review" aria-label={t`Result`}>
      <div className="lb-result">
        <p>
          <b>{t`${plural(waiting, { one: "# document", other: "# documents" })}`}</b>{" "}
          {t`${plural(waiting, { one: "waits in Documents to review.", other: "wait in Documents to review." })}`}{" "}
          <Trans>Every file has a row here.</Trans>
        </p>
        <a className="btn btn-primary" href={HREF.imports}>
          <Trans>Go to Documents to review</Trans>
        </a>
      </div>
      <Files rows={state.rows} selected={state.selected} select={state.select} />
      {nonPdf > 0 && (
        <Fold label={t`Left out: not PDFs`} end={<span className="meta">{nonPdf}</span>}>
          <p className="muted lb-wrap">
            {leftOut.join(", ")}
            {nonPdf > leftOut.length && t`, and ${nonPdf - leftOut.length} more`}
          </p>
        </Fold>
      )}
      <Problem text={state.error} />
    </section>
  );
}

/** The dock's Details of the selected file: what it is, and what it still needs from the person. */
export function ImportDetails({
  state,
  inbox,
  path,
}: {
  state: FolderImportState;
  inbox: InboxState;
  path: readonly Location[];
}) {
  const { t } = useLingui();
  const short = useShortPath();
  const row = state.selected;
  if (row === undefined || state.task === undefined)
    return (
      <p className="muted lb-pad" id="file-none">
        <Trans>Select a file of the result to see it here.</Trans>
      </p>
    );
  const { document, file } = row;
  const target = document === undefined ? undefined : inboxReaderTarget(document);
  return (
    <DockScroll label={t`Selected file`}>
      <section className="ref-sec">
        <div className="ref-kind">
          <span className="chip">
            <Icon name="file-text" />
            PDF
          </span>
        </div>
        <h2 className="ref-title lb-wrap">{fileName(file.path)}</h2>
        <p className="ref-line lb-wrap">{short(`${folderOf(state.task)}${file.path}`)}</p>
        <FileState key={file.path} row={row} state={state} inbox={inbox} path={path} />
        {target !== undefined && (
          <div className="ref-actions">
            <a className="btn" href={readerHref(target)}>
              <Icon name="book-open" />
              <Trans>Open PDF</Trans>
            </a>
          </div>
        )}
      </section>
    </DockScroll>
  );
}

function FileState({
  row,
  state,
  inbox,
  path,
}: {
  row: FileRow;
  state: FolderImportState;
  inbox: InboxState;
  path: readonly Location[];
}) {
  const { t } = useLingui();
  const nameIn = libraryNameIn(path);
  const { document, file } = row;
  if (row.group === "failed")
    return (
      <div className="lb-state is-bad">
        <p>
          <Icon name="x-circle" />
          <span>
            <b>
              <Trans>Not read.</Trans>
            </b>{" "}
            {whyNotRead(file.reason).text}
          </span>
        </p>
        {state.stage === "result" && whyNotRead(file.reason).again && (
          <button className="btn btn-sm" type="button" id="file-retry" onClick={state.again}>
            <Icon name="refresh" />
            <Trans>Try again</Trans>
          </button>
        )}
      </div>
    );
  if (document === undefined) {
    const libraryId = state.task?.libraryId;
    return (
      <p className="lb-gap">
        {row.meta}.{" "}
        {file.sourceId !== undefined && libraryId !== undefined && (
          <a
            href={HREF.library}
            onClick={(event) => {
              event.preventDefault();
              goReference(`${libraryId}:${file.sourceId}`);
            }}
          >
            <Trans>Open that reference</Trans>
          </a>
        )}
      </p>
    );
  }
  if (document.heldBy !== undefined)
    return (
      <SameIdentifier
        row={document}
        held={document.heldBy}
        path={path}
        onAdd={() => inbox.open("add", [document.id])}
        onDiscard={() => inbox.open("discard", [document.id])}
      />
    );
  if (document.candidates !== undefined) return <WorksFound row={document} />;
  if (document.settled !== undefined && document.settled.answer !== "none")
    return (
      <div className="lb-state" role="status">
        <p>
          <Icon name="check-circle" />
          <span>
            <b>
              <Trans>Settled by you.</Trans>
            </b>{" "}
            {document.settled.answer === "new" ? t`Kept as a new work.` : document.fields.title}
          </span>
        </p>
      </div>
    );
  if (row.group === "incomplete")
    return (
      <>
        {(document.fields.title ?? "") !== "" && <p className="lb-gap">{row.meta}</p>}
        <Identify documentId={document.id} onFound={state.reload} />
      </>
    );
  return <p className="lb-gap">{row.meta}</p>;
}

/** An answer of the sources, or nothing when the network is off for the project. */
const online = <T,>(asked: Promise<T>): Promise<T | undefined> =>
  asked.catch((failure) => {
    if (refusalOf(failure).code !== "network_not_granted") throw failure;
    return undefined;
  });

/** Says which work a file is, by its DOI or its title. Both are looked up, and kept as typed when no source knows them. */
function Identify({ documentId, onFound }: { documentId: string; onFound(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const field = useId();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; wrong: boolean }>();
  const find = async () => {
    const what = identification(value);
    if ("wrong" in what) return setSaid({ text: what.wrong, wrong: true });
    setBusy(true);
    setSaid(undefined);
    const keep = (fields: object) => bridge.request("imports.update", { id: documentId, fields });
    try {
      if ("title" in what) {
        await keep(what);
        const found = await online(
          bridge.request("imports.findWorks", { id: documentId, title: what.title }),
        );
        // The works found are asked about in place of this field.
        if (found?.candidates === undefined)
          setSaid({
            text:
              found === undefined
                ? t`The title is kept as you typed it.`
                : t`No source knows this title. It is kept as you typed it.`,
            wrong: false,
          });
      } else {
        const answer = await online(bridge.request("imports.lookupDoi", { doi: what.doi }));
        await keep(answer?.status === "found" ? answer.fields : what);
        if (answer === undefined)
          setSaid({
            text: t`The network is off for this project, so nothing was looked up.`,
            wrong: false,
          });
        else if (answer.status !== "found")
          setSaid({ text: t`No source knows this DOI. It is kept as you typed it.`, wrong: false });
      }
      onFound();
    } catch (failure) {
      setSaid({ text: messageOf(failure), wrong: true });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <label className="field-label lb-gap" htmlFor={field}>
        <Trans>DOI or title</Trans>
      </label>
      <div className="lb-find">
        <input
          className="input"
          id={field}
          value={value}
          aria-describedby={`${field}-msg`}
          aria-invalid={said?.wrong === true}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && void find()}
        />
        <button className="btn" type="button" disabled={busy} onClick={() => void find()}>
          <Trans>Find</Trans>
        </button>
      </div>
      {said !== undefined && (
        <p
          className={said.wrong ? "field-msg" : "meta"}
          id={`${field}-msg`}
          role={said.wrong ? "alert" : "status"}
        >
          {said.text}
        </p>
      )}
    </>
  );
}
