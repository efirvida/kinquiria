import { type KeyboardEvent, useRef } from "react";
import { Icon } from "../../ui/Icon";
import { panelId, tabId } from "../../ui/Tabs";

export type DockTab = "agent" | "review" | "claim";

/**
 * The dock's tablist. It is `ui/Tabs` with the mockup's count after the Review label, which that
 * component does not draw.
 */
export function DockTabs({
  selected,
  reviewCount,
  onSelect,
}: {
  selected: DockTab;
  reviewCount: number;
  onSelect(tab: DockTab): void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const tabs = [
    { id: "agent", label: "Agent", icon: "sparkle" },
    { id: "review", label: "Review", icon: "comment" },
    { id: "claim", label: "Claim", icon: "target" },
  ] as const;
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const focused = tabs.findIndex((tab) => tabId("dock", tab.id) === document.activeElement?.id);
    const index = focused >= 0 ? focused : tabs.findIndex((tab) => tab.id === selected);
    const next =
      event.key === "ArrowRight"
        ? (index + 1) % tabs.length
        : event.key === "ArrowLeft"
          ? (index - 1 + tabs.length) % tabs.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? tabs.length - 1
              : -1;
    const target = tabs[next];
    if (!target) return;
    event.preventDefault();
    onSelect(target.id);
    list.current?.querySelector<HTMLElement>(`#${tabId("dock", target.id)}`)?.focus();
  };
  return (
    // The keys are handled on the tablist, where they bubble up from the focused tab.
    <div
      className="tabbar"
      role="tablist"
      aria-label="Dock panels"
      ref={list}
      onKeyDown={onKeyDown}
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          className="tab"
          data-kind={tab.id === "agent" ? "agent" : undefined}
          role="tab"
          data-icon={tab.icon}
          type="button"
          id={tabId("dock", tab.id)}
          aria-selected={tab.id === selected}
          aria-controls={panelId("dock", tab.id)}
          tabIndex={tab.id === selected ? 0 : -1}
          onClick={() => onSelect(tab.id)}
        >
          <Icon name={tab.icon} />
          {tab.label}
          {tab.id === "review" && (
            <>
              {" "}
              <span className="tab-count">{reviewCount}</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}
