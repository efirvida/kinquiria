import { type KeyboardEvent, useId, useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";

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
  dock = false,
}: {
  disabled: boolean;
  dock?: boolean;
  reasonId?: string;
  hint?: string;
  /** The agent is busy: sending waits, and Stop is offered. */
  working: boolean;
  /** Resolves true when the message was taken, so that the box can be emptied. */
  onSend(text: string): Promise<boolean>;
  onStop(): void;
}) {
  const id = useId();
  // The conversation's model is chosen in Settings; the box shows which one the agent uses.
  const routing = useRequest("routing.get", dock ? { scope: "project" } : null);
  const model = routing.data?.rows.find((row) => row.kind === "conversation")?.model.value;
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
    <div className={dock ? "composer" : "s-composer"}>
      <div className="col">
        <div className="composer-box">
          <label className="sr-only" htmlFor={id}>
            Message the agent
          </label>
          <textarea
            className="textarea"
            id={id}
            rows={2}
            placeholder={
              dock
                ? "Message the agent. Type @ to mention a keyword, concept or reference."
                : undefined
            }
            value={text}
            disabled={disabled}
            aria-describedby={disabled ? (hint !== undefined ? hintId : reasonId) : undefined}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onKeyDown}
          />
          <div className="composer-bar">
            {dock ? (
              <>
                <label className="sr-only" htmlFor={`${id}-model`}>
                  Model
                </label>
                <select
                  className="select"
                  id={`${id}-model`}
                  {...(model
                    ? { title: "The conversation model is chosen in Settings, Models." }
                    : unavailable("No conversation model is chosen in Settings, Models"))}
                  disabled
                >
                  <option>{model ? model.id : "No model chosen"}</option>
                </select>
              </>
            ) : (
              <span className="grow" />
            )}
            {working && !dock && (
              <button className="btn btn-sm" type="button" onClick={onStop}>
                <Icon name="square" />
                Stop
              </button>
            )}
            <button
              className={dock ? "btn btn-sm btn-primary btn-icon send" : "btn btn-sm btn-primary"}
              type="button"
              aria-label={dock ? "Send message" : undefined}
              title={dock ? "Send (Enter)" : undefined}
              disabled={!canSend}
              onClick={() => void send()}
            >
              <Icon name="arrow-up" />
              {!dock && "Send"}
            </button>
          </div>
        </div>
        {hint !== undefined ? (
          <p className="composer-reason" id={hintId}>
            {hint}
          </p>
        ) : (
          <p className="composer-hint">
            {dock
              ? "Enter to send · Shift+Enter for a new line"
              : "Enter sends. Shift+Enter makes a new line."}
          </p>
        )}
      </div>
    </div>
  );
}
