import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { Tabs } from "../../ui/Tabs";
import { type AgentAsk, type AgentContext, ContextChip, DockAgent } from "../agent/DockAgent";

export type DockTab = "agent" | "reference" | "notes";

/**
 * The reader's dock (reader.html): the agent, the details of the reference, and the notes made on this source, which is
 * the tab a PDF opens on. Review is a tab only when something waits for a decision there, and nothing makes one yet.
 */
export function ReaderDock({
  tab,
  onTab,
  about,
  ask,
  details,
  notes,
}: {
  tab: DockTab;
  onTab(tab: DockTab): void;
  /** What the next question is about. */
  about: AgentContext;
  ask: AgentAsk | undefined;
  details: ReactNode;
  notes: ReactNode;
}) {
  const { t } = useLingui();
  const panel = (id: DockTab, children: ReactNode) => (
    <div
      className="dock-body"
      role="tabpanel"
      id={`panel-${id}`}
      aria-labelledby={`tab-${id}`}
      hidden={tab !== id}
    >
      {children}
    </div>
  );
  return (
    <aside className="dock np-dock" aria-label={t`Dock`}>
      <Tabs<DockTab>
        prefix=""
        label={t`Dock panels`}
        tabs={[
          { id: "agent", label: t`Agent`, icon: "sparkle" },
          { id: "reference", label: t`Details`, icon: "info" },
          { id: "notes", label: t`Notes`, icon: "sticky-note" },
        ]}
        selected={tab}
        onSelect={onTab}
      />
      {panel(
        "agent",
        <DockAgent
          about={<ContextChip about={about} />}
          thinking
          context={about.told}
          label={t`Agent conversation`}
          placeholder={t`Message the agent. Type @ to add a note or a reference.`}
          ask={ask}
        >
          <p className="muted">
            {t`Ask about what is selected here. The answer says where in your sources it comes from.`}
          </p>
        </DockAgent>,
      )}
      {panel("reference", details)}
      {panel("notes", notes)}
    </aside>
  );
}
