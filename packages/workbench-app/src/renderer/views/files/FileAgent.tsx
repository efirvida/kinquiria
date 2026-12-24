import { Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useRef, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Composer } from "../agent/Composer";
import { SessionTranscript } from "../agent/SessionTranscript";
import { baseName } from "./types";

/** The words of the message: what it is about, then what the person asked. */
const promptFor = (
  path: string,
  selection: string | undefined,
  text: string,
  line?: number,
): string =>
  selection === undefined || selection.trim() === ""
    ? `About the file ${path}${line === undefined ? "" : `, line ${line}`}: ${text}`
    : `About this part of the file ${path}:\n\n${selection}\n\n${text}`;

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

  const send = useCallback(
    async (path: string, text: string, selection?: string, line?: number): Promise<boolean> => {
      try {
        let sessionId = known.current[path];
        if (sessionId === undefined) {
          const created = await bridge.request("agent.session.create", { kind: "research" });
          sessionId = created.sessionId;
          const mine = sessionId;
          setSessions((current) => ({ ...current, [path]: mine }));
        }
        await bridge.request("agent.prompt", {
          sessionId,
          text: promptFor(path, selection, text, line),
        });
        setFailure(undefined);
        setPart(undefined);
        return true;
      } catch (error) {
        setFailure(messageOf(error));
        return false;
      }
    },
    [bridge],
  );
  const ask = useCallback(
    (path: string, task: string | undefined, selection?: string) => {
      if (task !== undefined) return void send(path, task, selection);
      setPart(selection === undefined ? undefined : { path, text: selection });
      setFocus({});
    },
    [send],
  );
  return { sessions, failure, part, focus, send, ask };
}

/** The Agent tab of the dock of Files. */
export function FileAgent({
  path,
  line,
  agent,
}: {
  path: string | undefined;
  /** The line the person is on, in a file that is asked about by its text (a manuscript). */
  line: number | undefined;
  agent: ReturnType<typeof useFileAgent>;
}) {
  const { t } = useLingui();
  const part = agent.part?.path === path ? agent.part?.text : undefined;
  const name = path === undefined ? undefined : baseName(path);
  const whole = line === undefined ? name : t`${name}, line ${line}`;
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
      {agent.failure}
    </p>
  );
  if (path !== undefined && sessionId !== undefined)
    return (
      <SessionTranscript
        key={sessionId}
        sessionId={sessionId}
        about={about}
        placeholder={placeholder}
        focus={agent.focus}
        prompt={(text) => promptFor(path, part, text, line)}
      >
        {failure}
      </SessionTranscript>
    );
  return (
    <>
      <div className="dock-scroll">
        {failure}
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
      </div>
      <Composer
        dock
        about={about}
        placeholder={placeholder}
        focus={agent.focus}
        disabled={path === undefined}
        working={false}
        onSend={(text) =>
          path === undefined ? Promise.resolve(false) : agent.send(path, text, part, line)
        }
        onStop={() => undefined}
      />
    </>
  );
}
