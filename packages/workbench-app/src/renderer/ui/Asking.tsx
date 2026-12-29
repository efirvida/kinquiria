import { useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, type ReactNode, useState } from "react";
import { createPortal } from "react-dom";
import { messageOf } from "../bridge/bridge";
import { Reason } from "./AgentModel";
import { Icon } from "./Icon";
import { Modal } from "./Modal";

/** A `required` field with nothing in it. */
const UNANSWERED = "input:invalid, select:invalid, textarea:invalid";

/** The frame of a dialog with fields: what it asks, the refusal in words, Cancel and the one button that does it. */
export function Asking({
  title,
  note,
  go,
  danger = false,
  alert = false,
  blocked = false,
  look = "is-modal lg-modal",
  onGo,
  onCancel,
  children,
}: {
  title: string;
  note?: string;
  /** The words of the button. */
  go: string;
  danger?: boolean;
  /** It confirms a change of what there is. */
  alert?: boolean;
  /** There is nothing to do yet. */
  blocked?: boolean;
  /** The window's classes, where the place has its own. */
  look?: string;
  /** Resolves false when something is still to be written. */
  onGo(): Promise<unknown>;
  onCancel(): void;
  children: ReactNode;
}) {
  const { t } = useLingui();
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<string>();
  const act = async (window: Element | null) => {
    // What has no answer yet is asked for; nothing is answered for the person.
    const open = window?.querySelector<HTMLElement>(UNANSWERED);
    if (open) return open.focus();
    setWorking(true);
    setFailure(undefined);
    try {
      await onGo();
    } catch (error) {
      setFailure(messageOf(error));
    }
    setWorking(false);
  };
  /** Enter in a field of one line does what the button does, unless the field has its own use for it. */
  const onEnter = (event: KeyboardEvent<HTMLDivElement>) => {
    const field = event.target;
    if (
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      !(field instanceof HTMLInputElement) ||
      ["checkbox", "radio", "search"].includes(field.type) ||
      field.closest("form") !== null ||
      !event.currentTarget.contains(field)
    )
      return;
    event.preventDefault();
    if (!working && !blocked) void act(event.currentTarget);
  };
  return createPortal(
    <Modal title={title} alert={alert} className={look} onCancel={onCancel} onEnter={onEnter}>
      {note !== undefined && <p className="dialog-note">{note}</p>}
      {children}
      {failure !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          <Reason text={failure} />
        </p>
      )}
      <div className="dialog-actions">
        <button className="btn" type="button" onClick={onCancel}>
          {t`Cancel`}
        </button>
        <button
          className={`btn ${danger ? "btn-danger" : "btn-primary"}`}
          type="button"
          disabled={working || blocked}
          {...(alert ? { "data-autofocus": true } : {})}
          onClick={(event) => void act(event.currentTarget.closest(".modal, .is-modal"))}
        >
          {go}
        </button>
      </div>
    </Modal>,
    document.body,
  );
}
