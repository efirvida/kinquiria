import { useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { type TabSpec, Tabs } from "../../ui/Tabs";
import { Unavailable } from "../../ui/Unavailable";
import { Composer } from "../agent/Composer";
import { SessionTranscript } from "../agent/SessionTranscript";
import { VariablesPanel } from "./VariablesPanel";

type DockTab = "variables" | "agent" | "review" | "claim";

/** The notebook's dock (notebook-dock.html): Variables first, then the Agent, Review and Claim of every other dock. */
const TABS: readonly TabSpec<DockTab>[] = [
  { id: "variables", label: "Variables", icon: "table" },
  { id: "agent", label: "Agent", icon: "sparkle" },
  { id: "review", label: "Review", icon: "comment" },
  { id: "claim", label: "Claim", icon: "target" },
];

/**
 * Asks the agent about the notebook: the first message starts a code session that is told which notebook and which
 * cell it is about, and the dock then shows its trace and its confirmations (to edit, add or run a cell it asks first).
 */
function NotebookAgent({ path, cell }: { path: string | undefined; cell: number | undefined }) {
  const bridge = useBridge();
  const [sessionId, setSessionId] = useState<string>();
  const [failure, setFailure] = useState<string>();
  if (sessionId !== undefined)
    return (
      <SessionTranscript sessionId={sessionId}>
        <p className="meta">About {path}. It asks before it edits, adds or runs a cell.</p>
      </SessionTranscript>
    );
  return (
    <>
      <div className="dock-scroll">
        <p className="meta">
          Ask about {path ?? "this notebook"}
          {cell === undefined ? "" : `, cell ${cell}`}. The agent reads the notebook; to edit, add
          or run a cell it asks first.
        </p>
        {failure !== undefined && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {failure}
          </p>
        )}
      </div>
      <Composer
        dock
        disabled={path === undefined}
        working={false}
        onSend={async (text) => {
          try {
            const created = await bridge.request("agent.session.create", { kind: "code" });
            setSessionId(created.sessionId);
            await bridge.request("agent.prompt", {
              sessionId: created.sessionId,
              text: `About the notebook ${path}${cell === undefined ? "" : `, cell ${cell}`}: ${text}`,
            });
            return true;
          } catch (error) {
            setFailure(messageOf(error));
            return false;
          }
        }}
        onStop={() => undefined}
      />
    </>
  );
}

export function NotebookDock({
  path,
  cell,
  waiting,
  tab,
  onTab,
}: {
  path: string | undefined;
  /** Cells the agent wrote and nobody has run: the Agent tab says how many. */
  waiting: number;
  /** One-based place of the selected cell. */
  cell: number | undefined;
  tab: DockTab;
  onTab(tab: DockTab): void;
}) {
  return (
    <aside className="dock" aria-label="Dock">
      <Tabs<DockTab>
        prefix="dock"
        label="Dock panels"
        tabs={TABS.map((spec) => (spec.id === "agent" ? { ...spec, count: waiting } : spec))}
        selected={tab}
        onSelect={onTab}
      />
      {tab === "variables" ? (
        <VariablesPanel path={path} />
      ) : tab === "agent" ? (
        <div
          className="dock-body"
          role="tabpanel"
          id="panel-dock-agent"
          aria-labelledby="tab-dock-agent"
          aria-label="Agent"
        >
          <div className="dock-head">
            <h2>Agent</h2>
          </div>
          <NotebookAgent path={path} cell={cell} />
        </div>
      ) : (
        <div
          className="dock-body"
          role="tabpanel"
          id={`panel-dock-${tab}`}
          aria-labelledby={`tab-dock-${tab}`}
          aria-label={tab === "review" ? "Review" : "Claim"}
        >
          <Unavailable title={tab === "review" ? "Review" : "Claim"}>
            {tab === "review"
              ? "Comments and threads on a notebook have no review sidecar server method."
              : "Claim bindings have no server method."}
          </Unavailable>
        </div>
      )}
    </aside>
  );
}
