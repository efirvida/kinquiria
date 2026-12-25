import { Trans } from "@lingui/react/macro";
import { type FormEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { NeedsModel, useAgentModel } from "../../ui/AgentModel";

/** A question another control puts in the box for the person to send ("Explain this"); a new object each time it is asked. */
export interface Draft {
  readonly text: string;
}

interface AskBoxProps {
  placeholder: string;
  /** What the question is about, in words: "Cell 2 of fatigue-sn-fit". */
  about: string;
  draft?: Draft | undefined;
  /** The agent is working: what is written waits. */
  busy: boolean;
  /** Resolves true when the message was taken, so that the box can be emptied. */
  onSend(text: string): Promise<boolean>;
}

/**
 * The box under a conversation about one thing on screen (notebook.html, environments.html): what it is about, and Send. Enter sends and
 * Shift+Enter makes a new line.
 */
export function AskBox(props: AskBoxProps) {
  const agent = useAgentModel();
  if (agent.state === "unknown") return null;
  if (agent.state === "none")
    return (
      <div className="composer">
        <NeedsModel />
      </div>
    );
  return <Box {...props} cannot={agent.state === "blocked" ? agent.why : undefined} />;
}

function Box({
  placeholder,
  about,
  draft,
  busy,
  cannot,
  onSend,
}: AskBoxProps & {
  /** Why the model cannot be used now, in words. */
  cannot: string | undefined;
}) {
  const reasonId = useId();
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (draft === undefined) return;
    setText(draft.text);
    box.current?.focus();
  }, [draft]);
  const send = async () => {
    if (busy || sending || text.trim() === "") return;
    setSending(true);
    const taken = await onSend(text.trim());
    setSending(false);
    if (taken) setText("");
  };
  return (
    <form
      className="composer"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void send();
      }}
    >
      <div className="composer-box">
        <label className="sr-only" htmlFor={id}>
          <Trans>Ask the agent</Trans>
        </label>
        <textarea
          className="textarea"
          id={id}
          ref={box}
          rows={2}
          placeholder={placeholder}
          value={text}
          disabled={cannot !== undefined}
          aria-describedby={cannot === undefined ? undefined : reasonId}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void send();
          }}
        />
        <div className="composer-bar">
          <span className="meta">{about}</span>
          <button
            className="btn btn-sm btn-primary send"
            type="submit"
            disabled={busy || sending || cannot !== undefined}
          >
            <Trans>Send</Trans>
          </button>
        </div>
      </div>
      {cannot !== undefined && (
        <p className="composer-hint" id={reasonId} role="status">
          {cannot}
        </p>
      )}
    </form>
  );
}
