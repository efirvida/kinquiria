import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";
import { togglePanel, usePanels } from "./panels";

/** The element a view drew for a panel, found again whenever the view re-draws its panels. */
function useTarget(selector: string, hasDock: boolean): Element | null {
  const [target, setTarget] = useState<Element | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a view change (hasDock) is the reason to look again
  useLayoutEffect(() => {
    const root = document.querySelector(".workbench");
    const find = () => setTarget(document.querySelector(selector));
    find();
    if (!root) return;
    const observer = new MutationObserver(find);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [selector, hasDock]);
  return target;
}

const COPY = { name: "dock", key: "Ctrl+J", icon: "panel-right" } as const;

function Button({ hidden }: { hidden: boolean }) {
  const { name, key, icon } = COPY;
  const verb = hidden ? "Show" : "Hide";
  return (
    <button
      className="btn btn-ghost btn-icon btn-sm panel-toggle"
      type="button"
      aria-label={`${verb} ${name}`}
      title={`${verb} the ${name} (${key})`}
      onClick={() => togglePanel("dock")}
    >
      <Icon name={icon} />
    </button>
  );
}

interface RailTab {
  element: HTMLElement;
  icon: IconName;
  /** The Agent tab, whose icon is the agent's colour. */
  agent: boolean;
  label: string;
}

/** The tabs of the dock, read from the tab strip the view drew (a hidden dock stays mounted). */
function useDockTabs(hasDock: boolean): RailTab[] {
  const [tabs, setTabs] = useState<RailTab[]>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a view change (hasDock) is the reason to look again
  useLayoutEffect(() => {
    const root = document.querySelector(".workbench");
    const read = () => {
      const found = [
        ...document.querySelectorAll<HTMLElement>(
          '.dock [role="tablist"][aria-label="Dock panels"] [role="tab"]',
        ),
      ].map((element) => ({
        element,
        icon: (element.dataset.icon ?? "panel-right") as IconName,
        agent: element.dataset.kind === "agent",
        label: (element.dataset.label ?? element.textContent ?? "").trim(),
      }));
      setTabs((before) =>
        before.length === found.length &&
        before.every(
          (tab, at) => tab.element === found[at]?.element && tab.label === found[at]?.label,
        )
          ? before
          : found,
      );
    };
    read();
    if (!root) return;
    const observer = new MutationObserver(read);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [hasDock]);
  return tabs;
}

/** The collapsed dock: one icon per tab; pressing one opens the dock on that tab. */
function Rail({ tabs }: { tabs: RailTab[] }) {
  return (
    <aside className="dock-rail panel-rail" aria-label="Dock, collapsed">
      {tabs.map((tab) => (
        <button
          key={tab.label}
          className={`rail-btn${tab.agent ? " is-agent" : ""}`}
          type="button"
          aria-label={`Open the ${tab.label} panel`}
          title={tab.label}
          onClick={() => {
            togglePanel("dock");
            tab.element.click();
          }}
        >
          <Icon name={tab.icon} size="lg" />
        </button>
      ))}
    </aside>
  );
}

/**
 * The dock has a button at the right end of its tab strip; a hidden dock leaves a slim strip at its
 * edge with the button that brings it back. The side panel has none: as in VS Code, pressing the
 * activity that is already open hides it and shows it again (ui/ActivityBar.tsx).
 */
export function PanelToggles({ hasDock }: { hasDock: boolean }) {
  const panels = usePanels();
  const dockHead = useTarget(".dock .tabbar, .dock", hasDock);
  const tabs = useDockTabs(hasDock);
  return (
    <>
      {hasDock &&
        dockHead &&
        !panels.dock.hidden &&
        createPortal(<Button hidden={false} />, dockHead, "dock")}
      {hasDock && panels.dock.hidden && tabs.length > 0 && <Rail tabs={tabs} />}
      {hasDock && panels.dock.hidden && tabs.length === 0 && (
        <div className="panel-strip panel-strip-dock">
          <Button hidden />
        </div>
      )}
    </>
  );
}
