import { type KeyboardEvent, useId, useState } from "react";
import { Icon } from "../../ui/Icon";

/**
 * The message box. Enter sends and Shift+Enter makes a new line. When it is disabled, the reason
 * is its accessible description: `reasonId` names text already on the page, `hint` is shown here.
 */
export function Composer({
  disabled,
  reasonId,
  hint,
  working,
  onSend,
  onStop,
}: {
  disabled: boolean;
  reasonId?: string;
  hint?: string;
  /** The agent is busy: sending waits, and Stop is offered. */
  working: boolean;
  /** Resolves true when the message was taken, so that the box can be emptied. */
  onSend(text: string): Promise<boolean>;
  onStop(): void;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const canSend = !disabled && !working && !sending && text.trim() !== "";

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    const taken = await onSend(text);
    setSending(false);
    if (taken) setText("");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void send();
  };

  return (
    <div className="s-composer">
      <div className="col">
        <div className="composer-box">
          <label className="sr-only" htmlFor={id}>
            Message the agent
          </label>
          <textarea
            className="textarea"
            id={id}
            rows={2}
            value={text}
            disabled={disabled}
            aria-describedby={disabled ? (hint !== undefined ? hintId : reasonId) : undefined}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onKeyDown}
          />
          <div className="composer-bar">
            <span className="grow" />
            {working && (
              <button className="btn btn-sm" type="button" onClick={onStop}>
                <Icon name="square" />
                Stop
              </button>
            )}
            <button
              className="btn btn-sm btn-primary"
              type="button"
              disabled={!canSend}
              onClick={() => void send()}
            >
              <Icon name="arrow-up" />
              Send
            </button>
          </div>
        </div>
        {hint !== undefined ? (
          <p className="composer-reason" id={hintId}>
            {hint}
          </p>
        ) : (
          <p className="composer-hint">Enter sends. Shift+Enter makes a new line.</p>
        )}
      </div>
    </div>
  );
}
