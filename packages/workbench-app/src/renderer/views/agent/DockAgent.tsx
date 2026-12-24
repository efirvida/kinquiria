import { type ReactNode, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Composer } from "./Composer";
import { SessionTranscript } from "./SessionTranscript";
import { useFirstChoice } from "./useModels";

/**
 * The Agent tab of a dock. The first message starts a session; the next ones go on with it. The agent is told what the
 * question is about (`context`); the person reads it over the message box (`about`).
 */
export function DockAgent({
  about,
  inBox = false,
  context,
  label,
  above,
  children,
}: {
  about?: ReactNode;
  /** That line is inside the box, which has nothing but Send (ledger.html). */
  inBox?: boolean;
  context: string | undefined;
  /** The name of the conversation's region, where the mockup gives it one before the first message. */
  label?: string;
  /** What the page says above the conversation, before and after the first message. */
  above?: ReactNode;
  /** What the tab says before the first message. */
  children: ReactNode;
}) {
  const bridge = useBridge();
  const [sessionId, setSessionId] = useState<string>();
  const [error, setError] = useState<string>();
  const { choice, control } = useFirstChoice();
  if (sessionId !== undefined)
    return (
      <SessionTranscript sessionId={sessionId} about={about} inBox={inBox} context={context}>
        {above}
      </SessionTranscript>
    );
  const body =
    error === undefined ? (
      children
    ) : (
      <p className="notice is-error" role="alert">
        <Icon name="alert" />
        {error}
      </p>
    );
  return (
    <>
      {label === undefined ? (
        <div className="dock-scroll">
          {above}
          {body}
        </div>
      ) : (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
        <section className="dock-scroll" tabIndex={0} aria-label={label}>
          {above}
          {body}
        </section>
      )}
      <Composer
        {...(inBox ? { place: "plain", inside: about } : { place: "dock", about, model: control })}
        onSend={async (text) => {
          try {
            const session = await bridge.request("agent.session.create", {
              kind: "research",
              ...choice,
            });
            await bridge.request("agent.prompt", {
              ...session,
              text,
              ...(context === undefined ? {} : { about: context }),
            });
            setSessionId(session.sessionId);
            setError(undefined);
            return true;
          } catch (failure) {
            setError(messageOf(failure));
            return false;
          }
        }}
      />
    </>
  );
}
