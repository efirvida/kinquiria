import { type ReactNode, useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Composer } from "./Composer";
import { DockTurns } from "./Conversation";
import { DialogCard } from "./DialogCard";
import { answeredWords } from "./DialogRemember";
import type { Offer } from "./remember-rows";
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
  label = "Agent conversation",
  box,
  onAsked,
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
  label?: string;
  /** The message box of the place that shows the session, instead of the dock's own. */
  box?(busy: boolean, send: (text: string) => Promise<boolean>): ReactNode;
  /** The agent asks to run or change a notebook cell; `undefined` when it no longer does. */
  onAsked?(offer: Offer | undefined): void;
}) {
  const bridge = useBridge();
  const conversation = useConversation(sessionId);
  const sessions = useRequest("agent.sessions", {});
  useEvent("agent.state", sessions.reload);
  const session = sessions.data?.sessions.find((item) => item.id === sessionId);
  const [error, setError] = useState<string>();
  // What the last answer did, until the agent asks again.
  const [answered, setAnswered] = useState<string>();
  const first = conversation.dialogs[0]?.request;
  const offer = first?.kind === "confirm" ? first.remember : undefined;
  const offerKey = offer === undefined ? undefined : conversation.dialogs[0]?.dialogId;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `offerKey` stands for the offer
  useEffect(() => {
    onAsked?.(offer);
    if (offerKey !== undefined) setAnswered(undefined);
    return () => onAsked?.(undefined);
  }, [offerKey, onAsked]);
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
  const send = (text: string) =>
    attempt(() => bridge.request("agent.prompt", { sessionId, text: prompt(text) }));
  return (
    <>
      <section
        className="dock-scroll"
        ref={scroller}
        // The mockup names the dock's scrolling conversation (agent-dock-grounded.html): a region a keyboard can scroll.
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
        tabIndex={0}
        aria-label={label}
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
                const request = dialog.request;
                if (request.kind === "confirm" && request.remember !== undefined)
                  setAnswered(
                    answeredWords(
                      request.remember,
                      typeof answer === "object" && answer !== null
                        ? answer.approved
                        : answer === true,
                    ),
                  );
                conversation.reload();
              })
            }
          />
        ))}
        {answered !== undefined && (
          <p className="saved-line" role="status">
            {answered}
          </p>
        )}
        {(error ?? conversation.error ?? sessions.error) !== undefined && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {error ?? conversation.error ?? sessions.error}
          </p>
        )}
      </section>
      {box !== undefined ? (
        box(session ? isBusy(session.state) : false, send)
      ) : (
        <Composer
          dock
          about={about}
          {...(placeholder === undefined ? {} : { placeholder })}
          focus={focus}
          disabled={!session}
          working={session ? isBusy(session.state) : false}
          onSend={send}
          onStop={() => undefined}
        />
      )}
    </>
  );
}
