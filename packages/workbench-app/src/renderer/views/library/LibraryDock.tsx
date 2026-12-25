import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import type { IconName } from "../../ui/Icon";
import { Tabs } from "../../ui/Tabs";
import { type AgentContext, LibraryAgent } from "./LibraryAgent";

export type LibraryDockTab = "agent" | "reference" | "review";

/**
 * The dock of every Library page (ADR-0075 decision 5): the agent, and the details of what is selected. Review is a tab
 * only when something waits for a decision there.
 */
export function LibraryDock({
  tab,
  onTab,
  icon = "file-text",
  label,
  id = "reference",
  className = "lb-dock",
  about,
  review,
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
  /** What waits for a decision about the thing selected. */
  review?: ReactNode;
  /** The Details of the page. */
  children: ReactNode;
}) {
  const { t } = useLingui();
  const shown = tab === "review" && review === undefined ? "reference" : tab;
  return (
    <aside className={`dock ${className}`} aria-label={t`Dock`}>
      <Tabs<string>
        prefix=""
        label={t`Dock panels`}
        tabs={[
          { id: "agent", label: t`Agent`, icon: "sparkle" },
          { id, label: label ?? t`Details`, icon },
          ...(review === undefined
            ? []
            : [{ id: "review", label: t`Review`, icon: "list-checks" as const, count: 1 }]),
        ]}
        selected={shown === "reference" ? id : shown}
        onSelect={(chosen) => onTab(chosen === id ? "reference" : (chosen as LibraryDockTab))}
      />
      <div
        className="dock-body"
        role="tabpanel"
        id="panel-agent"
        aria-labelledby="tab-agent"
        hidden={shown !== "agent"}
      >
        <LibraryAgent about={about} />
      </div>
      <div
        className="dock-body"
        role="tabpanel"
        id={`panel-${id}`}
        aria-labelledby={`tab-${id}`}
        hidden={shown !== "reference"}
      >
        {children}
      </div>
      {review !== undefined && (
        <div
          className="dock-body"
          role="tabpanel"
          id="panel-review"
          aria-labelledby="tab-review"
          hidden={shown !== "review"}
        >
          {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=region; a section would restyle it */}
          <div
            className="dock-scroll"
            role="region"
            aria-label={t`Suggestions`}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
            tabIndex={0}
          >
            {review}
          </div>
        </div>
      )}
    </aside>
  );
}

/** The scrolling part of a Details tab; `label` makes it a region of its own, as some mockups draw it. */
export function DockScroll({
  label,
  id,
  children,
}: {
  label?: string;
  /** What the mockup of the page calls it. */
  id?: string;
  children: ReactNode;
}) {
  if (label === undefined)
    return (
      <div className="dock-scroll ref-scroll" id={id}>
        {children}
      </div>
    );
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=region; a section would restyle it
    <div
      className="dock-scroll ref-scroll"
      id={id}
      role="region"
      aria-label={label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
      tabIndex={0}
    >
      {children}
    </div>
  );
}
