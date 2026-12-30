import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Reason, useHasModel } from "../../ui/AgentModel";
import { Failure } from "../../ui/Failure";
import { Icon, type IconName } from "../../ui/Icon";
import { Composer } from "./Composer";
import { SessionTranscript } from "./SessionTranscript";
import { useFirstChoice } from "./useModels";

/** What a question is about: how it is shown to the person, and how the agent is told. */
export interface AgentContext {
  readonly icon?: IconName;
  readonly shown: string;
  readonly told: string;
}

/** A question asked from elsewhere on the page; without `text` it only puts the caret in the box. A new object asks again. */
export interface AgentAsk {
  readonly text?: string;
}

/** A question a person often asks: what its button says, and the whole of what is written in the box. */
export interface Offer {
  readonly label: string;
  readonly text: string;
}

/** What the question is about, as a chip over the message box (note-parts.js `agent`). */
export function ContextChip({ about }: { about: AgentContext | readonly AgentContext[] }) {
  const { t } = useLingui();
  return (
    <div className="np-context">
      {[about].flat().map(({ icon, shown }) => (
        <span key={shown} className="chip" title={t`The question is about this`}>
          <Icon name={icon ?? "file-text"} />
          <span className="trunc">{shown}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * The Agent tab of a dock. The first message starts a session; the next ones go on with it. The agent is told what the
 * question is about (`context`); the person reads it over the message box (`about`).
 */
export function DockAgent({
  about,
  inBox = false,
  thinking = false,
  context,
  label,
  above,
  placeholder,
  ask,
  offers = [],
  children,
}: {
  about?: ReactNode;
  /** That line is inside the box, which has nothing but Send (ledger.html). */
  inBox?: boolean;
  /** How much the model thinks is chosen here too. */
  thinking?: boolean;
  context: string | undefined;
  /** The name of the conversation's region, where the mockup gives it one before the first message. */
  label?: string;
  /** What the page says above the conversation, before and after the first message. */
  above?: ReactNode;
  placeholder?: string;
  ask?: AgentAsk | undefined;
  /** Questions a person often asks here; choosing one writes it in the box. */
  offers?: readonly (string | Offer)[];
  /** What the tab says before the first message, when there is a model. */
  children: ReactNode;
}) {
  const bridge = useBridge();
  const hasModel = useHasModel();
  const [sessionId, setSessionId] = useState<string>();
  const [error, setError] = useState<string>();
  const [draft, setDraft] = useState<{ readonly text: string }>();
  const { choice, control } = useFirstChoice();
  const send = useCallback(
    async (text: string) => {
      try {
        const session =
          sessionId === undefined
            ? await bridge.request("agent.session.create", { kind: "research", ...choice })
            : { sessionId };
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
    },
    [bridge, sessionId, choice, context],
  );
  const latest = useRef(send);
  latest.current = send;
  useEffect(() => {
    if (ask?.text !== undefined) void latest.current(ask.text);
  }, [ask]);
  const failure = error !== undefined && (
    <Failure>
      <Reason text={error} />
    </Failure>
  );
  const box = { ...(placeholder === undefined ? {} : { placeholder }), focus: ask };
  if (sessionId !== undefined)
    return (
      <SessionTranscript
        sessionId={sessionId}
        about={about}
        inBox={inBox}
        context={context}
        {...box}
      >
        {above}
        {failure}
      </SessionTranscript>
    );
  const body = (
    <>
      {above}
      {failure || (hasModel && children)}
      {hasModel && offers.length > 0 && (
        <div className="np-ask">
          {offers
            .map((offer) => (typeof offer === "string" ? { label: offer, text: offer } : offer))
            .map(({ label, text }) => (
              <button
                key={label}
                className="btn btn-sm"
                type="button"
                onClick={() => setDraft({ text })}
              >
                {label}
              </button>
            ))}
        </div>
      )}
    </>
  );
  return (
    <>
      {label === undefined || !hasModel ? (
        <div className="dock-scroll">{body}</div>
      ) : (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
        <section className="dock-scroll" tabIndex={0} aria-label={label}>
          {body}
        </section>
      )}
      <Composer
        {...(inBox
          ? { place: "plain", inside: about }
          : { place: "dock", about, thinking, model: control })}
        {...box}
        draft={draft}
        onSend={send}
      />
    </>
  );
}
