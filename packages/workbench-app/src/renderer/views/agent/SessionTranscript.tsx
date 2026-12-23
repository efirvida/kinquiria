import { type ReactNode, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Composer } from "./Composer";
import { DockTurns } from "./Conversation";
import { DialogCard } from "./DialogCard";
import { isBusy } from "./types";
import { useConversation } from "./useConversation";
import { useFollowEnd } from "./useFollowEnd";

/** One agent session in a dock: its trace, its confirmations and the message box. */
export function SessionTranscript({
  sessionId,
  children,
  about,
  placeholder,
  focus,
  prompt = (text) => text,
}: {
  sessionId: string;
  children?: ReactNode;
  /** What the next message is about, over the message box. */
  about?: ReactNode;
  /** The words of the empty box, and when to put the caret in it (see `Composer`). */
  placeholder?: string;
  focus?: object | undefined;
  /** What the agent is sent for what the person typed. */
  prompt?(text: string): string;
}) {
  const bridge = useBridge();
  const conversation = useConversation(sessionId);
  const sessions = useRequest("agent.sessions", {});
  useEvent("agent.state", sessions.reload);
  const session = sessions.data?.sessions.find((item) => item.id === sessionId);
  const [error, setError] = useState<string>();
  const scroller = useRef<HTMLElement>(null);
  useFollowEnd(scroller, [conversation.items, conversation.dialogs]);
  const attempt = async (request: () => Promise<unknown>) => {
    try {
      await request();
      setError(undefined);
      return true;
    } catch (failure) {
      setError(messageOf(failure));
      return false;
    }
  };
  return (
    <>
      <section
        className="dock-scroll"
        ref={scroller}
        // The mockup names the dock's scrolling conversation (agent-dock-grounded.html): a region a keyboard can scroll.
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
        tabIndex={0}
        aria-label="Agent conversation"
      >
        {children}
        <DockTurns items={conversation.items} grounded={session?.grounded !== undefined} />
        {conversation.dialogs.map((dialog) => (
          <DialogCard
            key={dialog.dialogId}
            dialog={dialog}
            busy={false}
            onAnswer={(answer) =>
              void attempt(async () => {
                await bridge.request("agent.dialog.answer", {
                  sessionId,
                  dialogId: dialog.dialogId,
                  answer,
                });
                conversation.reload();
              })
            }
          />
        ))}
        {(error ?? conversation.error ?? sessions.error) !== undefined && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {error ?? conversation.error ?? sessions.error}
          </p>
        )}
      </section>
      <Composer
        dock
        about={about}
        {...(placeholder === undefined ? {} : { placeholder })}
        focus={focus}
        disabled={!session}
        working={session ? isBusy(session.state) : false}
        onSend={(text) =>
          attempt(() => bridge.request("agent.prompt", { sessionId, text: prompt(text) }))
        }
        onStop={() => undefined}
      />
    </>
  );
}
