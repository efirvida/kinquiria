import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Reason, useHasModel } from "../../ui/AgentModel";
import { Icon } from "../../ui/Icon";
import { AskBox, type Draft } from "./AskBox";
import type { Offer } from "./remember-rows";
import { GroundedDockBox, SessionTranscript } from "./SessionTranscript";

/**
 * The agent's tab beside one thing on screen (a notebook, an environment): the first message starts a session that is told what it
 * is about, and the tab then shows the conversation and the agent's questions.
 */
export function PlaceAgent({
  placeholder,
  about,
  here = about,
  subject,
  draft,
  onAsked,
}: {
  placeholder: string;
  /** What it is about, for the person and for the agent. */
  about: string;
  /** The same in fewer words, inside the message box. */
  here?: string | undefined;
  subject: string;
  draft?: Draft | undefined;
  /** The agent asks to run or change a cell, or no longer does. */
  onAsked?(offer: Offer | undefined): void;
}) {
  const hasModel = useHasModel();
  const { t } = useLingui();
  const bridge = useBridge();
  const [sessionId, setSessionId] = useState<string>();
  const [failure, setFailure] = useState<string>();
  // What the next question is not about: the person took it off the box. Another selection is asked about again.
  const [without, setWithout] = useState<string>();
  const [focus, setFocus] = useState<object>();
  const label = t`Conversation with the agent`;
  if (sessionId !== undefined)
    return (
      <SessionTranscript
        sessionId={sessionId}
        label={label}
        box={(busy, send, session) =>
          session?.grounded === undefined ? (
            <AskBox
              placeholder={placeholder}
              about={about}
              draft={draft}
              busy={busy}
              onSend={(text) => send(text, {}, subject)}
            />
          ) : (
            <GroundedDockBox
              session={session}
              inside={
                without !== subject && (
                  <p className="dk-about">
                    <Trans>
                      About <b>{here}</b>
                    </Trans>
                    <button
                      className="btn btn-ghost btn-icon btn-sm"
                      type="button"
                      aria-label={t`Do not send ${here}`}
                      title={t`Do not send ${here}`}
                      onClick={() => {
                        setWithout(subject);
                        setFocus({});
                      }}
                    >
                      <Icon name="x" />
                    </button>
                  </p>
                )
              }
              focus={focus}
              send={(text, extras) => send(text, extras, without === subject ? undefined : subject)}
            />
          )
        }
        {...(onAsked === undefined ? {} : { onAsked })}
      >
        {null}
      </SessionTranscript>
    );
  return (
    <>
      {hasModel ? (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
        <section className="dock-scroll" tabIndex={0} aria-label={label}>
          {failure !== undefined && (
            <p className="notice is-error" role="alert">
              <Icon name="alert" />
              <Reason text={failure} />
            </p>
          )}
        </section>
      ) : (
        <div className="dock-scroll" />
      )}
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
              text,
              about: subject,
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
