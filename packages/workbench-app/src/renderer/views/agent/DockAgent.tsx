import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Icon, type IconName } from "../../ui/Icon";
import { Composer } from "./Composer";
import { SessionTranscript } from "./SessionTranscript";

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
 * The Agent tab of a dock beside something a person reads or selects: the first message starts a research session, the
 * next ones go on with it, and the agent is told what the question is about.
 */
export function DockAgent({
  about,
  context,
  intro,
  label,
  placeholder,
  ask,
  offers = [],
}: {
  about: AgentContext | undefined;
  /** `about` as the place draws it over the message box. */
  context: ReactNode;
  /** What the tab says before the first question. */
  intro: ReactNode;
  /** The name of the scrolling region, where the page gives it one. */
  label?: string;
  placeholder?: string;
  ask?: AgentAsk | undefined;
  /** Questions a person often asks here; choosing one writes it in the box. */
  offers?: readonly string[];
}) {
  const bridge = useBridge();
  const [sessionId, setSessionId] = useState<string>();
  const [error, setError] = useState<string>();
  const [draft, setDraft] = useState<{ readonly text: string }>();
  const told = (text: string) => (about === undefined ? text : `${about.told}\n\n${text}`);
  const send = useCallback(
    async (text: string) => {
      try {
        const session =
          sessionId === undefined
            ? await bridge.request("agent.session.create", { kind: "research" })
            : { sessionId };
        await bridge.request("agent.prompt", { ...session, text });
        setSessionId(session.sessionId);
        setError(undefined);
        return true;
      } catch (failure) {
        setError(messageOf(failure));
        return false;
      }
    },
    [bridge, sessionId],
  );
  const latest = useRef({ send, told });
  latest.current = { send, told };
  useEffect(() => {
    if (ask?.text !== undefined) void latest.current.send(latest.current.told(ask.text));
  }, [ask]);
  const failure = error !== undefined && (
    <p className="notice is-error" role="alert">
      <Icon name="alert" />
      {error}
    </p>
  );
  const box = {
    about: context,
    ...(placeholder === undefined ? {} : { placeholder }),
    ...(ask === undefined ? {} : { focus: ask }),
  };
  if (sessionId !== undefined)
    return (
      <SessionTranscript sessionId={sessionId} prompt={told} {...box}>
        {failure || null}
      </SessionTranscript>
    );
  return (
    <>
      <div
        className="dock-scroll"
        {...(label === undefined ? {} : { role: "region", "aria-label": label, tabIndex: 0 })}
      >
        {failure || <p className="muted">{intro}</p>}
        {offers.length > 0 && (
          <div className="np-ask">
            {offers.map((text) => (
              <button
                key={text}
                className="btn btn-sm"
                type="button"
                onClick={() => setDraft({ text })}
              >
                {text}
              </button>
            ))}
          </div>
        )}
      </div>
      <Composer
        dock
        disabled={false}
        working={false}
        onSend={(text) => send(told(text))}
        onStop={() => undefined}
        draft={draft}
        {...box}
      />
    </>
  );
}
