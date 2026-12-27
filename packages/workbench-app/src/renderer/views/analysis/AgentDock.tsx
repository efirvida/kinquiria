import { useLingui } from "@lingui/react/macro";
import type { ComponentProps } from "react";
import { Tabs } from "../../ui/Tabs";
import { PlaceAgent } from "../agent/PlaceAgent";

/** The dock of a page of Analysis that shows no document: the agent alone. */
export function AgentDock(agent: ComponentProps<typeof PlaceAgent>) {
  const { t } = useLingui();
  return (
    <aside className="dock an-dock" aria-label={t`Dock`}>
      <Tabs<"agent">
        prefix="dock"
        label={t`Dock panels`}
        tabs={[{ id: "agent", label: t`Agent`, icon: "sparkle" }]}
        selected="agent"
        onSelect={() => undefined}
      />
      <div
        className="dock-body"
        role="tabpanel"
        id="panel-dock-agent"
        aria-labelledby="tab-dock-agent"
      >
        <PlaceAgent {...agent} />
      </div>
    </aside>
  );
}
