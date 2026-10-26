import { type KeyboardEvent, type ReactNode, useRef } from "react";
import { Icon, type IconName } from "./Icon";

export interface TabSpec<Id extends string> {
  id: Id;
  label: string;
  icon: IconName;
}

export const tabId = (prefix: string, id: string) => `tab-${prefix}-${id}`;
export const panelId = (prefix: string, id: string) => `panel-${prefix}-${id}`;

/** A tablist with a roving tabindex: arrows, Home and End move between tabs and select them. */
export function Tabs<Id extends string>({
  prefix,
  label,
  tabs,
  selected,
  onSelect,
}: {
  prefix: string;
  label: string;
  tabs: readonly TabSpec<Id>[];
  selected: Id;
  onSelect(id: Id): void;
}) {
  const list = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // The focused tab is the one the key acts on; `selected` may lag a render behind fast key repeats.
    const focused = tabs.findIndex((tab) => tabId(prefix, tab.id) === document.activeElement?.id);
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
    list.current?.querySelector<HTMLElement>(`#${tabId(prefix, target.id)}`)?.focus();
  };

  return (
    // The keys are handled on the tablist, where they bubble up from the focused tab.
    <div className="tabbar" role="tablist" aria-label={label} ref={list} onKeyDown={onKeyDown}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          className="tab"
          role="tab"
          type="button"
          id={tabId(prefix, tab.id)}
          aria-selected={tab.id === selected}
          aria-controls={panelId(prefix, tab.id)}
          tabIndex={tab.id === selected ? 0 : -1}
          onClick={() => onSelect(tab.id)}
        >
          <Icon name={tab.icon} />
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function TabPanel({
  prefix,
  id,
  className,
  focusable = true,
  children,
}: {
  prefix: string;
  id: string;
  className?: string;
  /** False when the panel holds its own focusable scroll region. */
  focusable?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={className}
      role="tabpanel"
      id={panelId(prefix, id)}
      aria-labelledby={tabId(prefix, id)}
      tabIndex={focusable ? 0 : undefined}
    >
      {children}
    </div>
  );
}
