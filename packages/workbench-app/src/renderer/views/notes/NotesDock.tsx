import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { Tabs } from "../../ui/Tabs";
import { type AgentAsk, type AgentContext, ContextChip, DockAgent } from "../agent/DockAgent";

export type NotesTab = "agent" | "details";

/** The dock of Notes and of a map: the agent, asked about what is selected, and the details of it. */
export function NotesDock({
  tab,
  onTab,
  about,
  offers,
  ask,
  children,
}: {
  tab: NotesTab;
  onTab(tab: NotesTab): void;
  /** What the next question is about, the widest first; what is told is the last one's. */
  about: readonly AgentContext[];
  offers: readonly string[];
  ask: AgentAsk | undefined;
  children: ReactNode;
}) {
  const { t } = useLingui();
  return (
    <aside className="dock np-dock" aria-label={t`Dock`}>
      <Tabs<NotesTab>
        prefix=""
        label={t`Dock panels`}
        tabs={[
          { id: "agent", label: t`Agent`, icon: "sparkle" },
          { id: "details", label: t`Details`, icon: "info" },
        ]}
        selected={tab}
        onSelect={onTab}
      />
      <div
        className="dock-body"
        role="tabpanel"
        id="panel-agent"
        aria-labelledby="tab-agent"
        hidden={tab !== "agent"}
      >
        <DockAgent
          about={
            about.length === 0
              ? undefined
              : { shown: "", told: about.map(({ told }) => told).join("\n\n") }
          }
          context={about.length === 0 ? null : <ContextChip about={about} />}
          intro={
            <Trans>
              Ask about what is selected here. The answer says where in your sources it comes from.
            </Trans>
          }
          label={t`Agent conversation`}
          placeholder={t`Message the agent. Type @ to add a note or a reference.`}
          offers={offers}
          ask={ask}
        />
      </div>
      <div
        className="dock-body"
        role="tabpanel"
        id="panel-details"
        aria-labelledby="tab-details"
        hidden={tab !== "details"}
      >
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this region as a div (docs/design/mockups/notes.html) */}
        <div
          className="dock-scroll"
          role="region"
          aria-label={t`Details`}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls is reached with the keyboard
          tabIndex={0}
        >
          {children}
        </div>
      </div>
    </aside>
  );
}
