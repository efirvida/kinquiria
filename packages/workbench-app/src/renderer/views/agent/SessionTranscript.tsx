import { type ReactNode, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Composer } from "./Composer";
import { TraceItem } from "./Conversation";
import { DialogCard } from "./DialogCard";
import { isBusy } from "./types";
import { useConversation } from "./useConversation";
import { useFollowEnd } from "./useFollowEnd";

/** One agent session in a dock: its trace, its confirmations and the message box. */
export function SessionTranscript({
  sessionId,
  children,
}: {
  sessionId: string;
  children: ReactNode;
}) {
  const bridge = useBridge();
  const conversation = useConversation(sessionId);
  const sessions = useRequest("agent.sessions", {});
  useEvent("agent.state", sessions.reload);
  const session = sessions.data?.sessions.find((item) => item.id === sessionId);
  const [error, setError] = useState<string>();
  const scroller = useRef<HTMLDivElement>(null);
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
      <div className="dock-scroll" ref={scroller}>
        {children}
        {conversation.items.map((item) => (
          <TraceItem key={item.id} item={item} />
        ))}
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
      </div>
      <Composer
        dock
        disabled={!session}
        working={session ? isBusy(session.state) : false}
        onSend={(text) => attempt(() => bridge.request("agent.prompt", { sessionId, text }))}
        onStop={() => undefined}
      />
    </>
  );
}
