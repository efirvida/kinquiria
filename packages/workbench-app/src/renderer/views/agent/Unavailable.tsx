import { Trans } from "@lingui/react/macro";
import { settingsAt } from "../../route";
import { Icon } from "../../ui/Icon";

/** ADR-0013 decisions 20 and 21: no agent is connected, and the rest of the app works. */
export function Unavailable({ reason }: { reason: string }) {
  return (
    <div className="agent-unavailable">
      <div className="head">
        <Icon name="alert" size="lg" />
        <h1>
          <Trans>Agent unavailable</Trans>
        </h1>
      </div>
      <p id="agent-reason">{reason}</p>
      <p className="connect">
        <Icon name="plug" />
        <a href={settingsAt("settings-models", "connect")}>
          <Trans>Connect a provider to use the agent</Trans>
        </a>
      </p>
    </div>
  );
}
