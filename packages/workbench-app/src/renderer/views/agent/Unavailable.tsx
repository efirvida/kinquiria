import { Icon } from "../../ui/Icon";

/** ADR-0013 decisions 20 and 21: no agent is connected, and the rest of the app works. */
export function Unavailable({ reason }: { reason: string }) {
  return (
    <div className="agent-unavailable">
      <div className="head">
        <Icon name="alert" size="lg" />
        <h1>Agent unavailable</h1>
      </div>
      <p id="agent-reason">{reason}</p>
      {/* Settings is not built: this is words, not a link that goes nowhere. */}
      <p className="connect">
        <Icon name="clock" />
        <span>Connect a provider to use the agent</span>
        <span>(Settings not yet available)</span>
      </p>
    </div>
  );
}
