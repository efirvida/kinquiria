import { type KeyboardEvent, type ReactNode, useRef } from "react";
import { Icon, type IconName } from "./Icon";

export interface TabSpec<Id extends string> {
  id: Id;
  label: string;
  icon?: IconName;
  /** Under the label, in the larger "modes" look. */
  hint?: string;
  closeLabel?: string;
  /** A count after the label (the Agent tab's cells waiting), left out when it is zero. */
  count?: number;
  /** The count is the size of the tab's content, not something that waits: plain digits, drawn when it is zero too. */
  plainCount?: boolean;
  /** What the count counts, in words. */
  countTitle?: string;
}

export const tabId = (prefix: string, id: string) => `tab-${prefix ? `${prefix}-` : ""}${id}`;
export const panelId = (prefix: string, id: string) => `panel-${prefix ? `${prefix}-` : ""}${id}`;

/** A tablist with a roving tabindex: arrows, Home and End move between tabs and select them. */
export function Tabs<Id extends string>({
  prefix,
  label,
  tabs,
  selected,
  onSelect,
  look = "tabs",
  onClose,
}: {
  prefix: string;
  label: string;
  tabs: readonly TabSpec<Id>[];
  selected: Id;
  onSelect(id: Id): void;
  onClose?(id: Id): void;
  /** `modes` is the Discover mockup's mode switch: the same tablist, drawn larger. `flat` is a tablist inside a row that holds more. */
  look?: "tabs" | "modes" | "flat";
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
    <div
      className={{ tabs: "tabbar", modes: "modes", flat: "tablist-flat" }[look]}
      role="tablist"
      aria-label={label}
      ref={list}
      onKeyDown={onKeyDown}
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          className={look === "modes" ? "mode" : "tab"}
          data-kind={tab.id === "agent" ? "agent" : undefined}
          data-mode={look === "modes" ? tab.id : undefined}
          role="tab"
          data-icon={tab.icon}
          data-label={tab.label}
          type="button"
          id={tabId(prefix, tab.id)}
          aria-selected={tab.id === selected}
          aria-controls={panelId(prefix, tab.id)}
          tabIndex={tab.id === selected ? 0 : -1}
          onClick={() => onSelect(tab.id)}
        >
          {tab.icon !== undefined && <Icon name={tab.icon} />}
          {look === "modes" ? (
            <span className="mode-text">
              <span className="mode-name">{tab.label}</span>
              <span className="mode-sub">{tab.hint}</span>
            </span>
          ) : (
            tab.label
          )}
          {tab.plainCount === true ? (
            <span className="meta tnum">{tab.count}</span>
          ) : (
            tab.count !== undefined &&
            tab.count > 0 && (
              <span className="tab-count" title={tab.countTitle}>
                {tab.count}
              </span>
            )
          )}
          {tab.closeLabel && (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the mockup draws the close icon as an image (role img) inside the tab, so it has no key handler
            <span
              className="tab-close"
              role="img"
              aria-label={tab.closeLabel}
              onClick={(event) => {
                event.stopPropagation();
                onClose?.(tab.id);
              }}
            >
              <Icon name="x" size="sm" />
            </span>
          )}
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
