import { useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { go } from "../../route";
import { Icon } from "../../ui/Icon";
import { Composer } from "./Composer";
import { Conversation } from "./Conversation";
import { SessionState } from "./SessionState";
import { type Answer, isBusy, KIND_WORDS, kindIcon, type Session } from "./types";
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
                <Icon name={kindIcon(session.kind)} />
                {KIND_WORDS[session.kind].one}
              </span>
            </div>
            {session.kind === "literature" && (
              <button
                className="btn btn-ghost btn-icon btn-sm"
                type="button"
                aria-label="Open in Discover"
                title="Open in Discover"
                onClick={() => go("discover")}
              >
                <Icon name="external" />
              </button>
            )}
          </div>
          <div className="s-row s-meta">
            {session.kind === "literature" && (
              <>
                <span className="item">
                  <Icon name="compass" />
                  Started from Discover
                </span>
                <span className="dotsep" aria-hidden="true" />
              </>
            )}
            <SessionState state={session.state} />
          </div>
        </div>
      </header>
      {session.kind === "literature" && (
        <div className="s-mode">
          <div className="col">
            <Icon name="info" />
            <p>
              This search was started from Discover. Its results and relevance proposals are listed
              there; nothing is imported until you choose.
            </p>
          </div>
        </div>
      )}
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
