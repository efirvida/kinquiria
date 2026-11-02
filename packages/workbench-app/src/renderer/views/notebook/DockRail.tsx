import { Icon } from "../../ui/Icon";
import { plural } from "./chrome";
import { notBuilt } from "./controls";

/**
 * The dock collapsed to a rail: Agent, Review and Claim. The panels are not built for the
 * notebook; `waiting` is the number of cells whose metadata says the agent wrote them (ADR-0033).
 */
export function DockRail({ waiting }: { waiting: number }) {
  const count = `${plural(waiting, "cell")} waiting`;
  return (
    <aside className="dock-rail" aria-label="Dock, collapsed">
      <button
        className="rail-btn"
        type="button"
        aria-label={`Open the Agent panel, ${count}`}
        {...notBuilt(
          `the notebook's Agent panel is not built yet${waiting === 0 ? "" : ` (Agent ·${count})`}`,
        )}
      >
        <Icon name="sparkle" size="lg" className="rail-agent" />
        {waiting > 0 && <span className="rail-badge">{waiting}</span>}
      </button>
      <button
        className="rail-btn"
        type="button"
        aria-label="Open the Review panel"
        {...notBuilt("the notebook's Review panel is not built yet")}
      >
        <Icon name="comment" size="lg" />
      </button>
      <button
        className="rail-btn"
        type="button"
        aria-label="Open the Claim panel"
        {...notBuilt("the notebook's Claim panel is not built yet")}
      >
        <Icon name="target" size="lg" />
      </button>
    </aside>
  );
}
