import { Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useRef, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Reason, useHasModel } from "../../ui/AgentModel";
import { Icon } from "../../ui/Icon";
import { Composer } from "../agent/Composer";
import { SessionTranscript } from "../agent/SessionTranscript";
import { type ModelChoice, useFirstChoice } from "../agent/useModels";
import { baseName } from "./types";

/** What the agent is told a message is about. */
const contextOf = (path: string, selection: string | undefined, line?: number): string => {
  // A manuscript is changed only by suggestions that the person decides (ADR-0034), so the words of a change go there.
  const change = /\.tex$/i.test(path)
    ? " To change it, use manuscript_suggest: a new wording that is only in the answer cannot be accepted."
    : "";
  return selection === undefined || selection.trim() === ""
    ? `About the file ${path}${line === undefined ? "" : `, line ${line}`}.${change}`
    : `About this part of the file ${path}.${change}\n\n${selection}`;
};

/**
 * The conversations of Files, one per file: the first message starts a session that is told which file it is about.
 * `ask` starts one from a menu; without a task it only puts the caret in the message box.
 */
export function useFileAgent() {
  const bridge = useBridge();
  const [sessions, setSessions] = useState<Readonly<Record<string, string>>>({});
  const [failure, setFailure] = useState<string>();
  /** The part of the file the next message is about. */
  const [part, setPart] = useState<{ path: string; text: string }>();
  const [focus, setFocus] = useState<object>();
  const known = useRef(sessions);
  known.current = sessions;

  const inSession = useCallback(
    async (
      path: string,
      request: (sessionId: string) => Promise<unknown>,
      choice?: ModelChoice,
    ): Promise<void> => {
      let sessionId = known.current[path];
      if (sessionId === undefined) {
        const created = await bridge.request("agent.session.create", {
          kind: "research",
          ...choice,
        });
        sessionId = created.sessionId;
        const mine = sessionId;
        setSessions((current) => ({ ...current, [path]: mine }));
      }
      await request(sessionId);
      setFailure(undefined);
      setPart(undefined);
    },
    [bridge],
  );
  const send = useCallback(
    async (
      path: string,
      text: string,
      selection?: string,
      line?: number,
      choice?: ModelChoice,
    ): Promise<boolean> => {
      try {
        await inSession(
          path,
          (sessionId) =>
            bridge.request("agent.prompt", {
              sessionId,
              text,
              about: contextOf(path, selection, line),
            }),
          choice,
        );
        return true;
      } catch (error) {
        setFailure(messageOf(error));
        return false;
      }
    },
    [bridge, inSession],
  );
  const ask = useCallback(
    (path: string, task: string | undefined, selection?: string) => {
      if (task !== undefined) return send(path, task, selection);
      setPart(selection === undefined ? undefined : { path, text: selection });
      setFocus({});
      return Promise.resolve(true);
    },
    [send],
  );
  return { sessions, failure, part, focus, send, ask, inSession };
}

/** The Agent tab of the dock of Files. */
export function FileAgent({
  path,
  line,
  whole: named,
  agent,
}: {
  path: string | undefined;
  /** The line the person is on, in a file that is asked about by its text (a manuscript). */
  line: number | undefined;
  /** What the message is about, when that is not the file itself. */
  whole?: string | undefined;
  agent: ReturnType<typeof useFileAgent>;
}) {
  const { t } = useLingui();
  const { choice, control } = useFirstChoice();
  const hasModel = useHasModel();
  const part = agent.part?.path === path ? agent.part?.text : undefined;
  const name = path === undefined ? undefined : baseName(path);
  const whole = named ?? (line === undefined ? name : t`${name}, line ${line}`);
  const about = whole !== undefined && (
    <p className="fx-about">
      <span className="chip">
        <Icon name="target" />
        <span className="trunc">{part === undefined ? whole : t`${name}, the selected text`}</span>
      </span>
    </p>
  );
  const placeholder = t`Ask about this. Type @ to mention a file, a claim or a reference.`;
  const sessionId = path === undefined ? undefined : agent.sessions[path];
  const failure = agent.failure !== undefined && (
    <p className="notice is-error" role="alert">
      <Icon name="alert" />
      <Reason text={agent.failure} />
    </p>
  );
  if (path !== undefined && sessionId !== undefined)
    return (
      <SessionTranscript
        key={sessionId}
        sessionId={sessionId}
        about={about}
        placeholder={placeholder}
        thinking
        focus={agent.focus}
        context={contextOf(path, part, line)}
      >
        {failure}
      </SessionTranscript>
    );
  return (
    <>
      <div className="dock-scroll">
        {failure}
        {hasModel && (
          <p className="fx-empty">
            <Icon name="sparkle" />
            <br />
            {line === undefined ? (
              <Trans>
                Ask about this file, or ask for a change. Changes come back as suggestions.
              </Trans>
            ) : (
              <Trans>
                Ask about the text you selected, or ask for a change. Changes come back as
                suggestions.
              </Trans>
            )}
          </p>
        )}
      </div>
      <Composer
        place="dock"
        about={about}
        placeholder={placeholder}
        thinking
        focus={agent.focus}
        disabled={path === undefined}
        model={control}
        onSend={(text) =>
          path === undefined ? Promise.resolve(false) : agent.send(path, text, part, line, choice)
        }
      />
    </>
  );
}
