import { Trans } from "@lingui/react/macro";
import { useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { chooseSession } from "../../shell/useForYou";
import { when } from "./when";

/** Where and when the agent wrote a cell: the session, which opens, and the time. A session that was deleted leaves the time. */
export function AgentNote({
  at,
  session,
}: {
  at: string | undefined;
  session: string | undefined;
}) {
  const { data } = useRequest("agent.sessions", session === undefined ? null : {});
  const title = data?.sessions.find(({ id }) => id === session)?.title;
  const time = at === undefined ? "" : when(at);
  return (
    <span className="agent-note">
      {session === undefined || title === undefined ? (
        time
      ) : (
        <Trans>
          in{" "}
          <a className="cite" href={HREF.agent} onClick={() => chooseSession(session)}>
            {title}
          </a>
          , {time}
        </Trans>
      )}
    </span>
  );
}
