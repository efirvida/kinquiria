import { Trans } from "@lingui/react/macro";
import { type ReactNode, useId, useState } from "react";
import { createPortal } from "react-dom";
import { messageOf } from "../bridge/bridge";
import { Icon } from "./Icon";
import { Modal } from "./Modal";

/**
 * A dialog about a note or a map (note-parts.js `dialog`). `act` runs what was asked: while it runs the buttons wait,
 * and what went wrong is said in the dialog, which stays open.
 */
export function AskDialog({
  title,
  children,
  action,
  danger = false,
  wide = false,
  ready = true,
  act,
  onClose,
}: {
  title: string;
  /** What is asked is shown beside where it is from. */
  wide?: boolean;
  children: ReactNode;
  /** The words of the button that does it; without them the dialog only says something, and closes. */
  action?: string;
  danger?: boolean;
  ready?: boolean;
  act?(): Promise<unknown>;
  onClose(): void;
}) {
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<string>();
  const run = async () => {
    if (act === undefined || !ready || working) return;
    setWorking(true);
    try {
      await act();
      onClose();
    } catch (error) {
      setFailure(messageOf(error));
      setWorking(false);
    }
  };
  // Over the whole window, after everything else (note-parts.js puts it at the end of the body).
  return createPortal(
    <Modal title={title} className={`np-dialog${wide ? " is-wide" : ""}`} onCancel={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
      >
        <div className="np-body">{children}</div>
        {failure !== undefined && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {failure}
          </p>
        )}
        <div className="dialog-actions">
          <button className="btn" type="button" disabled={working} onClick={onClose}>
            {action === undefined ? <Trans>Close</Trans> : <Trans>Cancel</Trans>}
          </button>
          {action !== undefined && (
            <button
              className={`btn ${danger ? "btn-danger" : "btn-primary"}`}
              type="submit"
              disabled={working || !ready}
            >
              {action}
            </button>
          )}
        </div>
      </form>
    </Modal>,
    document.body,
  );
}

/** One line to write: the title of a note, the name of a map. */
export function NameDialog({
  title,
  label,
  action,
  initial = "",
  placeholder,
  note,
  save,
  onClose,
}: {
  title: string;
  label: string;
  action: string;
  initial?: string;
  placeholder?: string;
  note?: string | undefined;
  save(name: string): Promise<unknown>;
  onClose(): void;
}) {
  const id = useId();
  const [name, setName] = useState(initial);
  return (
    <AskDialog
      title={title}
      action={action}
      ready={name.trim() !== ""}
      act={() => save(name.trim())}
      onClose={onClose}
    >
      <div className="dialog-field">
        <label className="field-label" htmlFor={id}>
          {label}
        </label>
        <input
          className="input"
          id={id}
          autoComplete="off"
          data-autofocus
          placeholder={placeholder}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      {note !== undefined && <p className="dialog-note">{note}</p>}
    </AskDialog>
  );
}
