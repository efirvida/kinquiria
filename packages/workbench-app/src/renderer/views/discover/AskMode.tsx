import { useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { Unavailable } from "../agent/Unavailable";

/**
 * ADR-0013 decisions 9 and 20: this view starts nothing. With an agent it points to the Agent view;
 * without one it says why, and the other two modes work as they are.
 */
export function AskMode() {
  const status = useRequest("agent.status", {});
  if (status.data === undefined) {
    return (
      <p className="empty" role={status.error !== undefined ? "alert" : undefined}>
        {status.error ?? "Checking the agent…"}
      </p>
    );
  }
  if (!status.data.available) {
    return <Unavailable reason={status.data.reason ?? "No agent is connected."} />;
  }
  return (
    <section className="ask" aria-label="Ask the agent">
      <p>
        Put your research question to the agent. It searches and screens in its own session, and
        nothing is imported until you choose.
      </p>
      <p className="note">
        <Icon name="sparkle" />
        <span>Starts a session in the Agent view</span>
      </p>
      <div className="ask-go">
        <a className="btn btn-primary" href={HREF.agent}>
          <Icon name="sparkle" />
          Open the Agent view
        </a>
      </div>
    </section>
  );
}
