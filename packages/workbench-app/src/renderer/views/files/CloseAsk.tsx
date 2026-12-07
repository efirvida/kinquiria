import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import type { Answer, Failure } from "./closeAsk";
import { shapeOf } from "./closeAsk";
import { iconOf } from "./FileTree";
import { baseName } from "./types";

/**
 * The question asked before text that is not saved is dropped (files-close-unsaved.html): #one for one file, #many for several,
 * #save-failed after a save that did not happen. Cancel and the corner Close both leave the tabs open; Escape does not answer.
 */
export function CloseAsk({
  files,
  failure,
  onAnswer,
}: {
  /** The files with unsaved text, in the order of the tabs. */
  files: readonly string[];
  failure?: Failure | undefined;
  onAnswer(answer: Answer): void;
}) {
  const id = useId();
  const titleId = `${id}-title`;
  const noteId = `${id}-note`;
  const failed = failure !== undefined;
  // The page puts the focus on Cancel each time a state is shown (its script focuses `[autofocus]`): after a failed save too.
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (failure !== undefined) cancel.current?.focus();
  }, [failure]);
  const one = shapeOf(files) === "one";
  const name = baseName(failed ? failure.path : (files[0] ?? ""));
  // The page draws the dialog after the whole app (a scrim at the end of the body), whichever view asks: it is placed there.
  return createPortal(
    <Modal
      title=""
      alert
      labelledBy={titleId}
      describedBy={noteId}
      className="close-ask"
      onCancel={() => onAnswer("cancel")}
    >
      <h2 className="dialog-title" id={titleId}>
        {failed
          ? `${name} was not saved`
          : one
            ? `Save changes to ${name}?`
            : `${files.length} files have unsaved changes`}
      </h2>
      <p className="dialog-note" id={noteId}>
        {failed ? (
          "The tab stays open and your changes are still in it. Nothing was lost."
        ) : one ? (
          <>
            <b>{name}</b> has changes that are not saved. If you close it without saving, those
            changes are lost.
          </>
        ) : (
          "Closing now loses the changes in these files. Saving writes all of them."
        )}
      </p>
      {failed ? (
        <div className="notice is-error" role="alert">
          <Icon name="alert" />
          <div className="conflict-body">
            <h3 className="conflict-title">The file could not be written</h3>
            <p>{failure.reason}</p>
          </div>
        </div>
      ) : (
        !one && (
          <ul className="dialog-list" aria-label="Files with unsaved changes">
            {files.map((path) => (
              <li key={path}>
                <Icon name={iconOf({ kind: "file", name: baseName(path) })} />
                <span>{path}</span>
              </li>
            ))}
          </ul>
        )
      )}
      <div className="dialog-actions">
        <button className="btn ask-discard" type="button" onClick={() => onAnswer("discard")}>
          Don't save
        </button>
        <button
          className="btn"
          type="button"
          data-autofocus
          ref={cancel}
          onClick={() => onAnswer("cancel")}
        >
          Cancel
        </button>
        <button className="btn" type="button" onClick={() => onAnswer("save")}>
          <Icon name="check" />
          {one || failed ? "Save" : "Save all"}
        </button>
      </div>
    </Modal>,
    document.body,
  );
}
