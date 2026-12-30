import { type ReactNode, useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { Reason } from "./AgentModel";
import { Icon, type IconName } from "./Icon";
import { Modal } from "./Modal";

export interface AskAction {
  readonly label: string;
  readonly look?: "primary" | "danger";
  readonly icon?: IconName;
  /** Apart from the others, at the left: the answer that loses something. */
  readonly apart?: boolean;
  /** Has the focus when the question opens, and again when it opens with a refusal. */
  readonly focus?: boolean;
  readonly busy?: boolean;
  run(): void;
}

/**
 * The question of the application (files-shell.js `ask`): one heading, one sentence, the answers, and one corner Close that answers
 * nothing. Escape does not answer (identity.md, Modals). It is drawn at the end of the page, whichever view asks.
 */
export function Ask({
  title,
  note,
  error,
  wide = false,
  look = false,
  actions,
  onCancel,
  children,
}: {
  title: string;
  /** One sentence under the heading, when the heading does not say it all. */
  note?: ReactNode;
  /** What was answered did not happen: the heading and the reason, in words. */
  error?: readonly [string, string] | undefined;
  /** It has something to choose in it: a dialog, not a warning. */
  wide?: boolean;
  /** Wider still: what is chosen is shown beside the list. */
  look?: boolean;
  actions: readonly AskAction[];
  onCancel(): void;
  children?: ReactNode;
}) {
  const id = useId();
  const bar = useRef<HTMLDivElement>(null);
  const reason = error?.[1];
  useEffect(() => {
    if (reason !== undefined) bar.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, [reason]);
  // An answer that was not ready when the question opened gets its focus when it is, unless the person is writing.
  const ready = actions.some((action) => action.focus && !action.busy);
  useEffect(() => {
    if (ready && !document.activeElement?.matches("input, textarea"))
      bar.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, [ready]);
  return createPortal(
    <Modal
      title=""
      alert={!wide}
      labelledBy={`${id}-title`}
      {...(note === undefined ? {} : { describedBy: `${id}-note` })}
      className={`close-ask${look ? " is-look" : wide ? " is-wide" : ""}`}
      onCancel={onCancel}
    >
      <h2 className="dialog-title" id={`${id}-title`}>
        {title}
      </h2>
      {note !== undefined && (
        <p className="dialog-note" id={`${id}-note`}>
          {note}
        </p>
      )}
      {children}
      {error && (
        <div className="notice is-error" role="alert">
          <Icon name="alert" />
          <div>
            <h3 className="conflict-title">{error[0]}</h3>
            <p style={{ whiteSpace: "pre-line" }}>
              <Reason text={error[1]} />
            </p>
          </div>
        </div>
      )}
      <div className="dialog-actions" ref={bar}>
        {actions.map((action) => (
          <button
            key={action.label}
            className={`btn${action.look ? ` btn-${action.look}` : ""}${action.apart ? " ask-discard" : ""}`}
            type="button"
            disabled={action.busy}
            data-autofocus={action.focus ? "" : undefined}
            onClick={action.run}
          >
            {action.icon && <Icon name={action.icon} />}
            {action.label}
          </button>
        ))}
      </div>
    </Modal>,
    document.body,
  );
}
