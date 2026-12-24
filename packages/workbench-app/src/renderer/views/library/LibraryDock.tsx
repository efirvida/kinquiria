import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import type { IconName } from "../../ui/Icon";
import { Tabs } from "../../ui/Tabs";
import { type AgentContext, LibraryAgent } from "./LibraryAgent";

export type LibraryDockTab = "agent" | "reference";

/**
 * The dock of every Library page (ADR-0075 decision 5): the agent, and the details of what is selected. Review is a tab
 * only when something waits for a decision there, and nothing in the Library makes one yet.
 */
export function LibraryDock({
  tab,
  onTab,
  icon = "file-text",
  label,
  id = "reference",
  className = "lb-dock",
  about,
  children,
}: {
  tab: LibraryDockTab;
  onTab(tab: LibraryDockTab): void;
  icon?: IconName;
  /** The name of the second tab when it is not Details. */
  label?: string;
  /** What the mockup of the page calls that tab (`tab-…`, `panel-…`). */
  id?: string;
  className?: string;
  /** What the person asked the agent about. */
  about?: AgentContext | undefined;
  /** The Details of the page. */
  children: ReactNode;
}) {
  const { t } = useLingui();
  return (
    <aside className={`dock ${className}`} aria-label={t`Dock`}>
      <Tabs<string>
        prefix=""
        label={t`Dock panels`}
        tabs={[
          { id: "agent", label: t`Agent`, icon: "sparkle" },
          { id, label: label ?? t`Details`, icon },
        ]}
        selected={tab === "agent" ? tab : id}
        onSelect={(chosen) => onTab(chosen === "agent" ? "agent" : "reference")}
      />
      <div
        className="dock-body"
        role="tabpanel"
        id="panel-agent"
        aria-labelledby="tab-agent"
        hidden={tab !== "agent"}
      >
        <LibraryAgent about={about} />
      </div>
      <div
        className="dock-body"
        role="tabpanel"
        id={`panel-${id}`}
        aria-labelledby={`tab-${id}`}
        hidden={tab !== "reference"}
      >
        {children}
      </div>
    </aside>
  );
}

/** The scrolling part of a Details tab; `label` makes it a region of its own, as some mockups draw it. */
export function DockScroll({ label, children }: { label?: string; children: ReactNode }) {
  if (label === undefined) return <div className="dock-scroll ref-scroll">{children}</div>;
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=region; a section would restyle it
    <div
      className="dock-scroll ref-scroll"
      role="region"
      aria-label={label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
      tabIndex={0}
    >
      {children}
    </div>
  );
}
