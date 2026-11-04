import { useEffect, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Composer } from "./Composer";
import { NewSessionMenu } from "./NewSessionMenu";
import { SessionList } from "./SessionList";
import { SessionView } from "./SessionView";
import { isBusy, type StartableKind } from "./types";
import { Unavailable } from "./Unavailable";

const CHOSEN = "workbench.agent.session";

/** The Agent activity: sessions in the side panel, the conversation across the main area. */
export function AgentShell({ onStatus }: { onStatus(text: string | undefined): void }) {
  const bridge = useBridge();
  const status = useRequest("agent.status", {});
  const available = status.data?.available === true;
  const sessions = useRequest("agent.sessions", available ? {} : null);
  useEvent("agent.state", sessions.reload);
  // The scope or the counts of a grounded session changed: the header and the list row say so.
  useEvent("agent.scope", sessions.reload);
  useEvent("discover.changed", sessions.reload);
  const [chosen, setChosen] = useState(() => sessionStorage.getItem(CHOSEN) ?? undefined);
  const [problem, setProblem] = useState<string>();

  const list = sessions.data?.sessions ?? [];
  const current = list.find((session) => session.id === chosen) ?? list[0];

  const summary = !available
    ? status.data === undefined
      ? undefined
      : "Agent unavailable"
    : `${list.length} ${list.length === 1 ? "session" : "sessions"} · ${
        list.filter((session) => isBusy(session.state)).length
      } running`;
  useEffect(() => onStatus(summary), [onStatus, summary]);

  const choose = (id: string) => {
    sessionStorage.setItem(CHOSEN, id);
    setChosen(id);
  };
  const create = async (kind: StartableKind, grounded = false) => {
    try {
      const { sessionId } = await bridge.request("agent.session.create", {
        kind,
        ...(grounded ? { grounded: {} } : {}),
      });
      setProblem(undefined);
      choose(sessionId);
      sessions.reload();
    } catch (failure) {
      setProblem(messageOf(failure));
    }
  };

  let main = null;
  if (status.data === undefined) {
    main = (
      <p className="empty" role={status.error !== undefined ? "alert" : undefined}>
        {status.error ?? "Checking the agent…"}
      </p>
    );
  } else if (!available) {
    main = (
      <>
        <Unavailable reason={status.data.reason ?? "No agent is connected."} />
        <div className="agent-split" />
        <Composer
          disabled
          reasonId="agent-reason"
          working={false}
          onSend={async () => false}
          onStop={() => undefined}
        />
      </>
    );
  } else if (current === undefined) {
    main = (
      <>
        <p className="empty">Start a new session to write to the agent.</p>
        <div className="agent-split" />
        <Composer
          disabled
          hint="Start a new session first."
          working={false}
          onSend={async () => false}
          onStop={() => undefined}
        />
      </>
    );
  } else {
    main = <SessionView key={current.id} session={current} />;
  }

  return (
    <>
      <aside className="sidepanel" aria-label="Agent side panel">
        <div className="panel-head">
          <h2 className="panel-title">Agent</h2>
        </div>
        {available && <NewSessionMenu onCreate={(kind, grounded) => void create(kind, grounded)} />}
        <div className="panel-body">
          {problem !== undefined && (
            <p className="notice is-error" role="alert">
              <Icon name="alert" />
              {problem}
            </p>
          )}
          {available ? (
            <SessionList sessions={list} selected={current?.id} onSelect={choose} />
          ) : (
            <p className="empty">Sessions appear here once the agent is connected.</p>
          )}
        </div>
        <div className="panel-foot">
          <Icon name="info" />
          <span>The dock's Agent tab follows the session you open here.</span>
        </div>
      </aside>
      <main className="agent-main" aria-label="Agent session">
        {main}
      </main>
    </>
  );
}
