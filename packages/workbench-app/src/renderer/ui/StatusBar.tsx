import { useLingui } from "@lingui/react/macro";
import { Icon, type IconName } from "./Icon";
import { MenuButton, type MenuRow } from "./Menu";
import { usePublishedStatus } from "./viewStatus";

export interface StatusItem {
  /** A text-only item (the kind of the open file) has none. */
  icon?: IconName;
  /** Extra class of the icon, for an icon the mockup tints (the agent's sparkle). */
  iconClass?: string;
  text: string;
  title: string;
  disabled?: boolean;
  /** The item opens a menu of this name (the kind of the open file: "This file"). */
  menu?: { label: string; rows(): readonly MenuRow[] };
  /** What pressing the item does. */
  run?(): void;
  /** Only says something: nothing happens when it is pressed. */
  plain?: boolean;
  /** What was just done ("Undone"): said to a screen reader, and gone after a moment. */
  said?: boolean;
  /** The item takes the person to another page (the mockup's `a.sb-item`): LTeX+ not installed leads to Settings. */
  href?: string;
}

/** A view's status items: at the left, what it says about the work; at the right, after what runs. */
export interface ViewStatus {
  items: readonly StatusItem[];
  end: readonly StatusItem[];
}

const Sep = () => <span className="sb-sep" aria-hidden="true" />;

function Item({ item }: { item: StatusItem }) {
  const icon = item.icon !== undefined && (
    <Icon
      name={item.icon}
      {...(item.iconClass === undefined ? {} : { className: item.iconClass })}
    />
  );
  if (item.href !== undefined)
    return (
      <a className="sb-item" href={item.href} title={item.title}>
        {icon}
        {item.text}
      </a>
    );
  if (item.said)
    return (
      <span className="sb-msg" role="status">
        {item.text}
      </span>
    );
  if (item.menu !== undefined)
    return (
      <MenuButton
        className="sb-item"
        label={item.menu.label}
        rows={item.menu.rows}
        title={item.title}
      >
        {icon}
        {item.text}
      </MenuButton>
    );
  if (item.plain)
    return (
      <span className="sb-item" title={item.title || undefined}>
        {icon}
        {item.text}
      </span>
    );
  return (
    <button
      className="sb-item"
      type="button"
      aria-disabled={item.disabled || undefined}
      title={item.title}
      onClick={item.disabled ? undefined : item.run}
    >
      {icon}
      {item.text}
    </button>
  );
}

/**
 * The status bar shows what runs and what is wrong, and nothing that is as it should be (ADR-0075 decision 6). The
 * connection is always there for a screen reader (`role="status"`) and is seen only while there is none.
 */
export function StatusBar({
  connection,
  running,
  listOpen,
  onList,
}: {
  connection: { state: "connected" | "failed" | "connecting"; text: string };
  /** What runs now, the agent and the application together. */
  running: number;
  /** The "For you" list is open. */
  listOpen: boolean;
  onList(opener: HTMLElement): void;
}) {
  const { t } = useLingui();
  const published = usePublishedStatus();
  const items = published?.items ?? [];
  const end = published?.end ?? [];
  const well = connection.state === "connected";
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: a footer of the app is the page's contentinfo landmark, which takes a name.
    <footer className="statusbar" aria-label={t`Status bar`}>
      <div>
        <span
          role="status"
          className={well ? "sr-only" : `sb-item status status-${connection.state}`}
          title={well ? undefined : connection.text}
        >
          {!well && <Icon name={connection.state === "failed" ? "alert" : "clock"} />}
          {connection.text}
        </span>
        {items.map((item, at) => (
          <span key={item.text} className="sb-group">
            {(at > 0 || !well) && <Sep />}
            <Item item={item} />
          </span>
        ))}
      </div>
      <div>
        {running > 0 && (
          <button
            className="sb-item"
            id="running-button"
            data-for-you=""
            type="button"
            aria-haspopup="dialog"
            aria-expanded={listOpen}
            aria-controls="nc"
            title={t`${running} running. Show the list`}
            onClick={(event) => onList(event.currentTarget)}
          >
            <svg className="ring" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <circle className="trk" cx="8" cy="8" r="6" />
              <circle className="arc" cx="8" cy="8" r="6" />
            </svg>
            {t`${running} running`}
          </button>
        )}
        {end.map((item, at) => (
          <span key={item.menu?.label ?? item.text} className="sb-group">
            {(at > 0 || running > 0) && <Sep />}
            <Item item={item} />
          </span>
        ))}
      </div>
    </footer>
  );
}
