import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { type Kind, kindIcon } from "./types";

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
  kind,
  grounded = false,
  about,
  placeholder,
  focus,
  draft,
}: {
  /** What the message is about, over the box. */
  about?: ReactNode;
  disabled: boolean;
  /** The open session answers from the person's sources (ADR-0029): the box is "Ask your sources". */
  grounded?: boolean;
  dock?: boolean;
  /** The kind of the open session: the Agent view's composer draws agent.html's model bar for it. */
  kind?: Kind;
  placeholder?: string;
  /** Put the caret in the box; a new object asks again. */
  focus?: object | undefined;
  /** Words to put in the box, with the caret after them; a new object writes them again. */
  draft?: { readonly text: string } | undefined;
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
  const routing = useRequest(
    "routing.get",
    dock || kind !== undefined ? { scope: "project" } : null,
  );
  const model = routing.data?.rows.find((row) => row.kind === "conversation")?.model.value;
  const hintId = `${id}-hint`;
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  // As in agent.html the send button is always there; an empty message is simply not sent.
  const ready = !disabled && !working && !sending;
  const canSend = ready && text.trim() !== "";

  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focus !== undefined) box.current?.focus();
  }, [focus]);
  useEffect(() => {
    if (draft === undefined) return;
    setText(draft.text);
    box.current?.focus();
  }, [draft]);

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
        {about}
        <div className="composer-box">
          <label className="sr-only" htmlFor={id}>
            {grounded ? "Ask your sources" : "Message the agent"}
          </label>
          <textarea
            className="textarea"
            id={id}
            ref={box}
            rows={2}
            placeholder={
              placeholder !== undefined
                ? placeholder
                : dock
                  ? "Message the agent. Type @ to mention a keyword, concept or reference."
                  : grounded
                    ? "Ask your sources"
                    : "Message the agent"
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
            ) : grounded ? (
              <>
                <span className="composer-for">
                  <Icon name="book-open" />
                  {model ? `Grounded · ${model.id}` : "Grounded · no model chosen"}
                </span>
                <span className="grow" />
              </>
            ) : kind !== undefined ? (
              <>
                <span className="composer-for">
                  <Icon name={kindIcon(kind)} />
                  {model ? `Agent · ${model.id}` : "Agent · no model chosen"}
                </span>
                {kind === "literature" ? (
                  <span className="grow" />
                ) : (
                  <>
                    <label className="sr-only" htmlFor={`${id}-model`}>
                      Model
                    </label>
                    <select
                      className="select"
                      id={`${id}-model`}
                      {...unavailable("Choosing the model for this session")}
                      disabled
                    >
                      <option>{model ? model.id : "No model chosen"}</option>
                    </select>
                    <label className="sr-only" htmlFor={`${id}-thinking`}>
                      Thinking level
                    </label>
                    <select
                      className="select"
                      id={`${id}-thinking`}
                      {...unavailable("Choosing the thinking level")}
                      disabled
                    >
                      <option>Thinking: not available</option>
                    </select>
                    <button
                      className="btn btn-ghost btn-icon btn-sm"
                      type="button"
                      aria-label="Attach a file"
                      {...unavailable("Attaching a file")}
                      disabled
                    >
                      <Icon name="paperclip" />
                    </button>
                  </>
                )}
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
              className="btn btn-sm btn-primary btn-icon send"
              type="button"
              aria-label="Send message"
              title="Send (Enter)"
              disabled={!ready}
              onClick={() => void send()}
            >
              <Icon name="arrow-up" />
            </button>
          </div>
        </div>
        {hint !== undefined ? (
          <p className="composer-reason" id={hintId}>
            {hint}
          </p>
        ) : grounded ? (
          <p className="composer-hint">
            Mention <code>@</code> a source or a note to narrow the answer to it.
          </p>
        ) : about !== undefined ? null : (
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
