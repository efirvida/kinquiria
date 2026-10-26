import { useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Composer } from "./Composer";
import { Conversation } from "./Conversation";
import { SessionState } from "./SessionState";
import { type Answer, isBusy, KIND_WORDS, type Session } from "./types";
import { useConversation } from "./useConversation";

/** One session: its header, the trace with any open dialog, and the composer. */
export function SessionView({ session }: { session: Session }) {
  const bridge = useBridge();
  const conversation = useConversation(session.id);
  const [problem, setProblem] = useState<string>();
  const busy = isBusy(session.state);

  const attempt = async (run: () => Promise<unknown>): Promise<boolean> => {
    try {
      await run();
      setProblem(undefined);
      return true;
    } catch (failure) {
      setProblem(messageOf(failure));
      return false;
    }
  };

  const shown =
    problem ??
    (session.state === "error"
      ? (session.message ?? "The agent stopped unexpectedly.")
      : undefined) ??
    conversation.error;

  return (
    <section className="session" aria-label="Session">
      <header className="s-head">
        <div className="col">
          <div className="s-row">
            <div className="s-title-wrap">
              <h1 className="s-title">{session.title}</h1>
              <span className="kind-badge">
                <Icon name={session.kind === "research" ? "flask" : "code"} />
                {KIND_WORDS[session.kind].one}
              </span>
            </div>
          </div>
          <div className="s-row s-meta">
            <SessionState state={session.state} />
          </div>
        </div>
      </header>
      <Conversation
        items={conversation.items}
        dialogs={conversation.dialogs}
        busy={false}
        onAnswer={(dialogId, answer: Answer) =>
          void attempt(async () => {
            await bridge.request("agent.dialog.answer", {
              sessionId: session.id,
              dialogId,
              answer,
            });
            conversation.reload();
          })
        }
      />
      {shown !== undefined && (
        <div className="col">
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {shown}
          </p>
        </div>
      )}
      <Composer
        disabled={false}
        working={busy}
        onSend={(text) =>
          attempt(() => bridge.request("agent.prompt", { sessionId: session.id, text }))
        }
        onStop={() => void attempt(() => bridge.request("agent.abort", { sessionId: session.id }))}
      />
    </section>
  );
}
