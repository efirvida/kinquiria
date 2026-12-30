import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { useOnScreen } from "../../shell/on-screen";
import { chooseSession } from "../../shell/useForYou";
import { Reason, useAgentConnected } from "../../ui/AgentModel";
import { Failure } from "../../ui/Failure";
import { Icon } from "../../ui/Icon";
import { AskedFiles, askedFiles } from "./asked-files";
import { Composer } from "./Composer";
import { DockTurns } from "./Conversation";
import { DialogCard } from "./DialogCard";
import { answeredWords } from "./DialogRemember";
import type { GroundedContext } from "./GroundedAnswer";
import type { Offer } from "./remember-rows";
import { isBusy, type MessageExtras, type Session } from "./types";
import { useConversation } from "./useConversation";
import { useFollowEnd } from "./useFollowEnd";
import { useModels } from "./useModels";

/** In a dock an answer is read and its passages are opened; it is kept from the session's own page (ADR-0029). */
const IN_DOCK: GroundedContext = {
  selection: undefined,
  onNote: undefined,
  onCopy: undefined,
  onLook: undefined,
  inDock: true,
};

type Send = (text: string, extras?: MessageExtras, about?: string | undefined) => Promise<boolean>;

/**
 * The message box of a session that answers from the person's sources, in a dock (agent-dock-grounded.html): the same
 * box as on the session's own page, with what the question is about inside it.
 */
export function GroundedDockBox({
  session,
  inside,
  focus,
  send,
}: {
  session: Session;
  inside?: ReactNode;
  focus?: object | undefined;
  send: Send;
}) {
  const bridge = useBridge();
  const models = useModels(session);
  return (
    <Composer
      place="dock"
      grounded
      naming
      inside={inside}
      focus={focus}
      working={isBusy(session.state)}
      model={{
        models,
        onChoose: (choice) =>
          void bridge.request("agent.session.setModel", { sessionId: session.id, ...choice }),
      }}
      onSend={send}
    />
  );
}

/** The conversation's name, and the way to its own page. */
function DockHead({ session }: { session: Session }) {
  const { t } = useLingui();
  const open = t`Open this conversation in Agent`;
  return (
    <div className="dock-head">
      <h2 className="trunc" title={session.title}>
        {session.title}
      </h2>
      <a
        className="btn btn-ghost btn-icon btn-sm"
        href={HREF.agent}
        aria-label={open}
        title={open}
        onClick={() => chooseSession(session.id)}
      >
        <Icon name="external" />
      </a>
    </div>
  );
}

/** One agent session in a dock: its trace, its confirmations and the message box. */
export function SessionTranscript({
  sessionId,
  children,
  about,
  inBox = false,
  placeholder,
  thinking = false,
  focus,
  context,
  label,
  box,
  onAsked,
}: {
  sessionId: string;
  children?: ReactNode;
  /** What the next message is about, over the message box. */
  about?: ReactNode;
  /** That line is inside the box, which has nothing but Send (ledger.html). */
  inBox?: boolean;
  /** The words of the empty box, and when to put the caret in it (see `Composer`). */
  placeholder?: string;
  /** The dock also draws how long the model thinks. */
  thinking?: boolean;
  focus?: object | undefined;
  /** What the next message is about, as the agent is told; the conversation does not show it. */
  context?: string | undefined;
  label?: string;
  /** The message box of the place that shows the session, instead of the dock's own. */
  box?(busy: boolean, send: Send, session: Session | undefined): ReactNode;
  /** The agent asks to run or change a notebook cell; `undefined` when it no longer does. */
  onAsked?(offer: Offer | undefined): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const conversation = useConversation(sessionId);
  const connected = useAgentConnected();
  const sessions = useRequest("agent.sessions", connected ? {} : null);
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
  useOnScreen(sessionId, scroller);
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
  const grounded = session?.grounded !== undefined;
  const models = useModels(session ?? {});
  const send: Send = (text, extras = {}, about = context) =>
    attempt(() =>
      bridge.request("agent.prompt", {
        sessionId,
        text,
        ...extras,
        ...(about === undefined ? {} : { about }),
      }),
    );
  const problem =
    error ??
    (session?.state === "error"
      ? (session.message ?? t`The agent stopped unexpectedly.`)
      : undefined) ??
    conversation.error ??
    sessions.error;
  return (
    <>
      {grounded && <DockHead session={session} />}
      <section
        className="dock-scroll"
        ref={scroller}
        // The mockup names the dock's scrolling conversation (agent-dock-grounded.html): a region a keyboard can scroll.
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
        tabIndex={0}
        aria-label={(grounded ? undefined : label) ?? t`Agent conversation`}
      >
        {children}
        <AskedFiles value={askedFiles(conversation.dialogs)}>
          <DockTurns
            items={conversation.items}
            grounded={grounded ? IN_DOCK : undefined}
            working={session?.state === "working"}
            onCancel={() => void attempt(() => bridge.request("agent.abort", { sessionId }))}
          />
        </AskedFiles>
        {conversation.dialogs.map((dialog) => (
          <DialogCard
            key={dialog.dialogId}
            dialog={dialog}
            busy={conversation.answering === dialog.dialogId}
            onAnswer={(answer) =>
              void attempt(async () => {
                await conversation.answer(dialog.dialogId, answer);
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
              })
            }
          />
        ))}
        {answered !== undefined && (
          <p className="saved-line" role="status">
            {answered}
          </p>
        )}
        {/* Why there is no agent is said under the conversation, in place of the message box. */}
        {connected && problem !== undefined && (
          <Failure>
            <Reason text={problem} />
          </Failure>
        )}
      </section>
      {box !== undefined ? (
        box(session ? isBusy(session.state) : false, send, session)
      ) : grounded ? (
        <GroundedDockBox session={session} inside={about} focus={focus} send={send} />
      ) : (
        <Composer
          {...(inBox
            ? { place: "plain", inside: about }
            : {
                place: "dock",
                about,
                thinking,
                model: {
                  models,
                  onChoose: (choice) =>
                    void attempt(() =>
                      bridge.request("agent.session.setModel", { sessionId, ...choice }),
                    ).then(sessions.reload),
                },
              })}
          {...(placeholder === undefined ? {} : { placeholder })}
          focus={focus}
          disabled={!session}
          working={session ? isBusy(session.state) : false}
          onSend={send}
        />
      )}
    </>
  );
}
