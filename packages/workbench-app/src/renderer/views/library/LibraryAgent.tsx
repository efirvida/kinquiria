import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Composer } from "../agent/Composer";
import { SessionTranscript } from "../agent/SessionTranscript";

/** What a question is about: how it is shown to the person, and how the agent is told. */
export interface AgentContext {
  readonly shown: string;
  readonly told: string;
}

/**
 * The Agent tab of the Library dock. The first message starts a research session; the next ones go on with it. With
 * something selected as context, the agent is told what the question is about.
 */
export function LibraryAgent({
  about,
  children,
}: {
  about: AgentContext | undefined;
  /** What the page says above the conversation. */
  children?: ReactNode;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [sessionId, setSessionId] = useState<string>();
  const [error, setError] = useState<string>();
  const context = about !== undefined && (
    <p className="lb-about meta" id="agent-about">
      <Icon name="corner-down" />
      <span className="trunc">{t`About ${about.shown}`}</span>
    </p>
  );
  const told = (text: string) => (about === undefined ? text : `${about.told}\n\n${text}`);
  if (sessionId !== undefined)
    return (
      <SessionTranscript sessionId={sessionId} about={context} prompt={told}>
        {children}
      </SessionTranscript>
    );
  return (
    <>
      <div className="dock-scroll">
        {children}
        {error !== undefined ? (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {error}
          </p>
        ) : (
          <p className="muted">
            <Trans>Ask about your references. The agent proposes; you decide.</Trans>
          </p>
        )}
      </div>
      <Composer
        dock
        about={context}
        disabled={false}
        working={false}
        onSend={async (text) => {
          try {
            const session = await bridge.request("agent.session.create", { kind: "research" });
            await bridge.request("agent.prompt", { ...session, text: told(text) });
            setSessionId(session.sessionId);
            setError(undefined);
            return true;
          } catch (failure) {
            setError(messageOf(failure));
            return false;
          }
        }}
        onStop={() => undefined}
      />
    </>
  );
}
