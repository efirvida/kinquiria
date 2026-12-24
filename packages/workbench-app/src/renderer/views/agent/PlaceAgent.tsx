import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { AskBox, type Draft } from "./AskBox";
import type { Offer } from "./remember-rows";
import { SessionTranscript } from "./SessionTranscript";

/**
 * The agent's tab beside one thing on screen (a notebook, an environment): the first message starts a code session that is told what it
 * is about, and the tab then shows the conversation and the agent's questions.
 */
export function PlaceAgent({
  placeholder,
  about,
  subject,
  draft,
  onAsked,
}: {
  placeholder: string;
  /** What it is about, for the person and for the agent. */
  about: string;
  subject: string;
  draft?: Draft | undefined;
  /** The agent asks to run or change a cell, or no longer does. */
  onAsked?(offer: Offer | undefined): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [sessionId, setSessionId] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const label = t`Conversation with the agent`;
  if (sessionId !== undefined)
    return (
      <SessionTranscript
        sessionId={sessionId}
        label={label}
        box={(busy, send) => (
          <AskBox
            placeholder={placeholder}
            about={about}
            draft={draft}
            busy={busy}
            onSend={(text) => send(`${subject}: ${text}`)}
          />
        )}
        {...(onAsked === undefined ? {} : { onAsked })}
      >
        {null}
      </SessionTranscript>
    );
  return (
    <>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard */}
      <section className="dock-scroll" tabIndex={0} aria-label={label}>
        {failure !== undefined && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {failure}
          </p>
        )}
      </section>
      <AskBox
        placeholder={placeholder}
        about={about}
        draft={draft}
        busy={false}
        onSend={async (text) => {
          try {
            const created = await bridge.request("agent.session.create", { kind: "research" });
            await bridge.request("agent.prompt", {
              sessionId: created.sessionId,
              text: `${subject}: ${text}`,
            });
            setSessionId(created.sessionId);
            return true;
          } catch (error) {
            setFailure(messageOf(error));
            return false;
          }
        }}
      />
    </>
  );
}
