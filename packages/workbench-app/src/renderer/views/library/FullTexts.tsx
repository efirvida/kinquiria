import { useEffect, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { StatusLabel } from "../../ui/StatusLabel";
import type { FullTextsTask } from "./types";

type Yours = NonNullable<FullTextsTask["yours"]>[number];
type Native = {
  request(method: "dialog.chooseDocument", params: object): Promise<string | null>;
  request(method: "shell.openExternal", params: { url: string }): Promise<boolean>;
};

/**
 * The words for why a site stopped the lookup, from the recorded reason, in the mockup's two
 * phrases (library.html #fta): a sign-in or a login wall, or else a robot check.
 */
const reasonWords = (reason: string) =>
  /sign-?\s?in|log-?\s?in|HTTP 401/i.test(reason) ? "Sign-in page" : "Robot check";

/** Get full texts (docs/design/mockups/library.html, #get-full-texts): progress, counts, and what needs the person. */
export function FullTextsDialog({
  title,
  precount,
  task,
  yours,
  canNative,
  attachError,
  onOpenUrl,
  onAttach,
  onSkipSite,
  onCancel,
  onClose,
}: {
  title: string;
  precount: { missing: number; lookable: number; skipped: number } | undefined;
  task: FullTextsTask | undefined;
  yours: readonly Yours[];
  /** Only Electron opens the browser and the system's file dialog. */
  canNative: boolean;
  attachError: string | undefined;
  onOpenUrl(url: string): void;
  onAttach(item: Yours): void;
  /** The person skips a site waiting for its robot check; its references end for them to open. */
  onSkipSite(host: string): void;
  onCancel(): void;
  onClose(): void;
}) {
  const progress = task?.progress;
  const total = progress?.total ?? precount?.lookable ?? 0;
  const done = progress?.done ?? 0;
  const finished = task !== undefined && !["queued", "running"].includes(task.state);
  const percent = total === 0 ? (finished ? 100 : 0) : Math.round((done / total) * 100);
  const counts = progress?.counts ?? { stored: 0, no_open_copy: 0, open_it_yourself: 0, failed: 0 };
  const current = progress?.current ?? [];
  return (
    <Modal
      title={`Get full texts for ${title}`}
      className="fta"
      header={{
        icon: <Icon name="download" size="lg" />,
        note: "Looks for every reference without a full text: open-access copies, the publisher’s own page, and what your network can already open. It never goes around a paywall or a robot check.",
      }}
      onCancel={onClose}
    >
      {precount !== undefined && (
        <p className="precount">
          <span>
            <b>{precount.missing}</b> references have no full text
          </span>
          <span>
            <b>{precount.lookable}</b> can be looked up by DOI or arXiv id
          </span>
          <span>
            <b>{precount.skipped}</b> have no identifier and are skipped
          </span>
        </p>
      )}
      <div className="fta-run">
        <div className="prog-top">
          {finished ? (
            <>
              <b>
                {done} of {total} done
              </b>
              {task?.state === "done" && (
                <StatusLabel tone="on" icon="check-circle">
                  Finished
                </StatusLabel>
              )}
              {task?.state === "cancelled" && (
                <StatusLabel tone="off" icon="minus-circle">
                  Cancelled
                </StatusLabel>
              )}
              {task?.state === "failed" && (
                <StatusLabel tone="error" icon="x-circle">
                  Failed
                </StatusLabel>
              )}
            </>
          ) : (
            <>
              <b>
                Reference {Math.min(done + 1, Math.max(total, 1))} of {total}
              </b>
              <StatusLabel tone="on" icon="clock">
                Running in the background
              </StatusLabel>
            </>
          )}
          <span className="meta">{percent} %</span>
        </div>
        <span
          className="progress"
          role="progressbar"
          aria-label="Getting full texts"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          aria-valuetext={`Reference ${done} of ${total}`}
        >
          <span style={{ width: `${percent}%` }} />
        </span>
        {!finished && current[0] !== undefined && (
          <p className="current-file">
            <Icon name="file-text" />
            <span>Looking up</span>
            <code>{current[0]}</code>
            {current.length > 1 && (
              <span className="meta">and {current.length - 1} more at the same time</span>
            )}
          </p>
        )}
        {task?.error !== undefined && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {task.error}
          </p>
        )}
        {!finished && task?.waiting !== undefined && (
          <div className="notice is-warn fta-wait" role="status">
            <Icon name="lock" />
            <div>
              <p>
                <b>Waiting for you.</b> <code>{task.waiting.host}</code> asks you to confirm you are
                not a robot. Pass the check in the window that opened;{" "}
                {task.waiting.references === 1
                  ? "its reference waits and then goes on by itself."
                  : `its ${task.waiting.references} references wait and then go on by themselves.`}{" "}
                References on other sites keep going.
                {task.waiting.queued > 0 &&
                  (task.waiting.queued === 1
                    ? " 1 more site waits for its turn."
                    : ` ${task.waiting.queued} more sites wait for their turn.`)}
              </p>
              <button
                className="btn btn-sm"
                type="button"
                onClick={() => onSkipSite(task.waiting?.host ?? "")}
              >
                <Icon name="x" />
                Skip this site
              </button>
            </div>
          </div>
        )}
        <dl className="counts" aria-label="Running counts">
          <div>
            <dt>
              <StatusLabel tone="on" icon="check-circle">
                Stored
              </StatusLabel>
            </dt>
            <dd>{counts.stored}</dd>
          </div>
          <div>
            <dt>
              <StatusLabel tone="off" icon="minus-circle">
                No open copy
              </StatusLabel>
            </dt>
            <dd>{counts.no_open_copy}</dd>
          </div>
          <div>
            <dt>
              <StatusLabel tone="warn" icon="lock">
                Open it yourself
              </StatusLabel>
            </dt>
            <dd>{counts.open_it_yourself}</dd>
          </div>
          <div>
            <dt>
              <StatusLabel tone="error" icon="x-circle">
                Failed
              </StatusLabel>
            </dt>
            <dd>{counts.failed}</dd>
          </div>
        </dl>
      </div>
      {yours.length > 0 && (
        <div className="fta-yours">
          <h3 className="fta-sub" id="fta-yours-title">
            Open these yourself <span className="count">{yours.length}</span>
          </h3>
          <p className="meta">
            Their sites asked for a robot check or a sign-in. Open the page in your browser; if it
            gives you the PDF, attach the file here.
          </p>
          <ul className="dialog-list" aria-labelledby="fta-yours-title">
            {yours.map((item) => (
              <li key={item.qualifiedRef}>
                <span className="fta-ref">
                  <code>{item.qualifiedRef}</code>
                  <span className="fta-t" title={item.title}>
                    {item.title}
                  </span>
                </span>
                <span className="meta">{reasonWords(item.reason)}</span>
                <span className="fta-acts">
                  <button
                    className="btn btn-ghost btn-sm"
                    type="button"
                    disabled={!canNative}
                    title={canNative ? item.url : "Opening a browser needs the desktop app"}
                    onClick={() => onOpenUrl(item.url)}
                  >
                    <Icon name="external" />
                    Open in browser
                  </button>
                  <button
                    className="btn btn-ghost btn-sm"
                    type="button"
                    disabled={!canNative}
                    title={canNative ? undefined : "Choosing a file needs the desktop app"}
                    onClick={() => onAttach(item)}
                  >
                    <Icon name="upload" />
                    Attach a file…
                  </button>
                </span>
              </li>
            ))}
          </ul>
          {attachError !== undefined && (
            <p className="notice is-error" role="alert">
              <Icon name="alert" />
              {attachError}
            </p>
          )}
        </div>
      )}
      <p className="note">
        <Icon name="info" />
        <span>
          Several references are looked up at once, never more than two at the same site. Closing
          this window keeps it running; the task lives in the server. <b>Cancel</b> stops after the
          references in progress; what was stored stays. Running it again skips what already has a
          full text.
        </span>
      </p>
      {!finished && (
        <div className="dialog-actions">
          <button className="btn" type="button" onClick={onCancel}>
            <Icon name="x" />
            Cancel
          </button>
        </div>
      )}
    </Modal>
  );
}

/**
 * The toolbar's Get full texts: starts a pass for the shown library (or every writable one on the
 * path) and follows it. A pass already running for it is shown again rather than started twice.
 */
export function useFullTexts(libraryId: string | null) {
  const bridge = useBridge();
  const [open, setOpen] = useState(false);
  const [taskId, setTaskId] = useState<string>();
  const [tasks, setTasks] = useState<Record<string, FullTextsTask>>({});
  const [attached, setAttached] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string>();
  const [attachError, setAttachError] = useState<string>();
  const scope = libraryId === null ? {} : { libraryId };
  // The count is only for the dialog: asking before it opens would also ask for a read-only library.
  const precount = useRequest("library.fullTexts.preview", open ? scope : null);
  const listed = useRequest("tasks.list", {});
  useEffect(() => {
    const known = (listed.data?.tasks ?? []).filter(
      (task): task is FullTextsTask => task.kind === "full_texts",
    );
    setTasks((current) => ({ ...Object.fromEntries(known.map((t) => [t.id, t])), ...current }));
  }, [listed.data]);
  useEvent("task.updated", ({ task }) => {
    if (task.kind === "full_texts") setTasks((current) => ({ ...current, [task.id]: task }));
  });
  useEvent("library.changed", precount.reload);

  const running = Object.values(tasks).find(
    (task) =>
      task.libraryId === (libraryId ?? "") && (task.state === "queued" || task.state === "running"),
  );
  const task = taskId === undefined ? running : tasks[taskId];

  const start = async () => {
    setError(undefined);
    setAttachError(undefined);
    // The dialog opens on the click; the pass shows up in it as soon as the server answers.
    setOpen(true);
    if (running !== undefined) {
      setTaskId(running.id);
      return;
    }
    setTaskId(undefined);
    setAttached(new Set());
    try {
      const started = await bridge.request("library.fullTexts.start", scope);
      setTaskId(started.taskId);
    } catch (failure) {
      setOpen(false);
      setError(messageOf(failure));
    }
  };
  const native = bridge as unknown as Native;
  return {
    error,
    button: {
      onClick: () => void start(),
      running: running !== undefined,
    },
    dialog: open
      ? {
          precount: precount.data,
          task,
          yours: (task?.yours ?? []).filter((item) => !attached.has(item.qualifiedRef)),
          canNative: window.workbench !== undefined,
          attachError,
          onOpenUrl: (url: string) => void native.request("shell.openExternal", { url }),
          onAttach: async (item: Yours) => {
            setAttachError(undefined);
            const path = await native.request("dialog.chooseDocument", {});
            if (path === null) return;
            const at = item.qualifiedRef.indexOf(":");
            const library = item.qualifiedRef.slice(0, at);
            const sourceId = item.qualifiedRef.slice(at + 1);
            try {
              const result = await bridge.request("library.attachFile", {
                libraryId: library,
                sourceId,
                path,
              });
              if (result.accepted) setAttached((known) => new Set([...known, item.qualifiedRef]));
              else setAttachError(result.problems.join("; ") || "The file was not attached.");
            } catch (failure) {
              setAttachError(messageOf(failure));
            }
          },
          onSkipSite: (host: string) => {
            if (task !== undefined)
              void bridge.request("library.fullTexts.skipSite", { taskId: task.id, host });
          },
          onCancel: () => {
            if (task !== undefined)
              void bridge.request("library.fullTexts.cancel", { taskId: task.id });
          },
          onClose: () => setOpen(false),
        }
      : undefined,
  };
}
