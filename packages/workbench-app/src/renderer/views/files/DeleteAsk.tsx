import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";

/**
 * The question asked before a file or a folder is deleted (files-tree-actions.html: #delete-file, #delete-unsaved, #delete-folder,
 * #delete-refused). Cancel has the focus; Escape does not answer, the corner Close and Cancel both leave everything as it was.
 * A refusal from the server stays in the dialog, in words, and the question stays open.
 */
export function DeleteAsk({
  name,
  dir,
  unsaved,
  refusal,
  busy,
  onCancel,
  onConfirm,
}: {
  /** The entry's own name, without the trailing slash. */
  name: string;
  dir: boolean;
  /** The file is open with text that is not saved: it goes too. */
  unsaved: boolean;
  refusal?: string | undefined;
  busy: boolean;
  onCancel(): void;
  onConfirm(): void;
}) {
  const id = useId();
  const titleId = `${id}-title`;
  const noteId = `${id}-note`;
  // The mockup puts the focus on Cancel each time the question is shown; a refusal shows it again, and the Delete that was pressed is spent.
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (refusal !== undefined) cancel.current?.focus();
  }, [refusal]);
  const shown = dir ? `${name}/` : name;
  return createPortal(
    <Modal
      title=""
      alert
      labelledBy={titleId}
      describedBy={noteId}
      className="close-ask"
      onCancel={onCancel}
    >
      <h2 className="dialog-title" id={titleId}>
        Delete {shown}?
      </h2>
      <p className="dialog-note" id={noteId}>
        <b>{shown}</b>{" "}
        {dir
          ? "is deleted from the project. Only a folder with nothing in it can be deleted. This cannot be undone."
          : unsaved
            ? "is deleted from the project, and so are its changes that are not saved. This cannot be undone."
            : "is deleted from the project. This cannot be undone."}
      </p>
      {refusal !== undefined && (
        <div className="notice is-error" role="alert">
          <Icon name="alert" />
          <div className="conflict-body">
            <h3 className="conflict-title">
              {dir ? "The folder" : "The file"} could not be deleted
            </h3>
            <p>{refusal}</p>
          </div>
        </div>
      )}
      <div className="dialog-actions">
        <button className="btn" type="button" data-autofocus ref={cancel} onClick={onCancel}>
          Cancel
        </button>
        <button className="btn btn-danger" type="button" disabled={busy} onClick={onConfirm}>
          <Icon name="trash" />
          Delete
        </button>
      </div>
    </Modal>,
    document.body,
  );
}
