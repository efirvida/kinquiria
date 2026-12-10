import { Icon, type IconName } from "./Icon";
import { usePublishedStatus } from "./viewStatus";

export interface StatusItem {
  /** A text-only item (the mockup's "Cell 3 of 5") has none. */
  icon?: IconName;
  /** Extra class of the icon, for an icon the mockup tints (the agent's sparkle). */
  iconClass?: string;
  text: string;
  title: string;
  disabled?: boolean;
  /** The item takes the person to another page (the mockup's `a.sb-item`): LTeX+ not installed leads to Settings. */
  href?: string;
}

/** A view's status items: at the left after the connection, and at the right before the tasks. */
export interface ViewStatus {
  items: readonly StatusItem[];
  /** The environment the view works in, in place of the bar's "No environment". */
  environment?: StatusItem;
  /** What isolates the view's commands, in place of the bar's "Sandbox: not reported". */
  sandbox?: StatusItem;
  /** After the environment, which the status bar always draws. */
  afterEnvironment?: readonly StatusItem[];
  end: readonly StatusItem[];
}

const Sep = () => <span className="sb-sep" aria-hidden="true" />;

function Item({ item }: { item: StatusItem }) {
  if (item.href !== undefined)
    return (
      <a className="sb-item" href={item.href} title={item.title}>
        {item.icon !== undefined && (
          <Icon
            name={item.icon}
            {...(item.iconClass === undefined ? {} : { className: item.iconClass })}
          />
        )}
        {item.text}
      </a>
    );
  return (
    <button
      className="sb-item"
      type="button"
      aria-disabled={item.disabled || undefined}
      title={item.title}
    >
      {item.icon !== undefined && (
        <Icon
          name={item.icon}
          {...(item.iconClass === undefined ? {} : { className: item.iconClass })}
        />
      )}
      {item.text}
    </button>
  );
}

/**
 * The mockups' status bar: icon buttons. `connection` stays a `role="status"` item so a reader
 * hears when the link to the server changes; the rest are the view's own items.
 */
export function StatusBar({
  connection,
  items,
  running = 0,
  environmentFirst = false,
  afterEnvironment = [],
  endItems = [],
  environmentItem,
  sandboxItem,
}: {
  connection: { state: "connected" | "failed" | "connecting"; text: string };
  items: readonly StatusItem[];
  /** Tasks that are running now (`tasks.list`), shown at the right like the mockups' Tasks indicator. */
  running?: number;
  /** The Settings mockups list the environment before the kernel; every other mockup the reverse. */
  environmentFirst?: boolean;
  /** The view's own items after the environment (the notebook's agent cells not run). */
  afterEnvironment?: readonly StatusItem[] | undefined;
  /** The view's own items at the right, after the tasks (the notebook's selected cell and language). */
  endItems?: readonly StatusItem[] | undefined;
  /** The environment the view works in, in place of "No environment". */
  environmentItem?: StatusItem | undefined;
  /** What isolates the view's commands, in place of "Sandbox: not reported". */
  sandboxItem?: StatusItem | undefined;
}) {
  // What the view on screen published itself (the Files view); it comes after the shell's own items.
  const published = usePublishedStatus();
  const shownItems = [...items, ...(published?.items ?? [])];
  const shownAfter = [...afterEnvironment, ...(published?.afterEnvironment ?? [])];
  const shownEnd = [...endItems, ...(published?.end ?? [])];
  const kernel = (
    <>
      <Sep />
      <button
        className="sb-item"
        type="button"
        aria-disabled="true"
        title="Kernel: not yet available"
      >
        <Icon name="cpu" />
        No kernel
      </button>
    </>
  );
  const named = environmentItem ?? published?.environment;
  const environment = (
    <>
      <Sep />
      {named === undefined ? (
        <button
          className="sb-item"
          type="button"
          aria-disabled="true"
          title="Environment: not yet available"
        >
          <Icon name="box" />
          No environment
        </button>
      ) : (
        <Item item={{ icon: "box", ...named }} />
      )}
    </>
  );
  const isolation = sandboxItem ?? published?.sandbox;
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: a footer of the app is the page's contentinfo landmark, which takes a name.
    <footer className="statusbar" aria-label="Status bar">
      <div>
        <span
          role="status"
          className={`sb-item status status-${connection.state}`}
          title={connection.text}
        >
          <Icon name={connection.state === "failed" ? "alert" : "check-circle"} />
          {connection.text}
        </span>
        {shownItems.map((item) => (
          <span key={item.text} className="sb-group">
            <Sep />
            <Item item={item} />
          </span>
        ))}
        {environmentFirst && environment}
        {!shownItems.some((item) => item.icon === "cpu") && kernel}
        {!environmentFirst && environment}
        {shownAfter.map((item) => (
          <span key={item.text} className="sb-group">
            <Sep />
            <Item item={item} />
          </span>
        ))}
      </div>
      <div>
        <button
          className="sb-item"
          type="button"
          aria-expanded="false"
          aria-disabled="true"
          title={`Tasks: ${running} running. The list is not yet available`}
        >
          <svg className="ring" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <circle className="trk" cx="8" cy="8" r="6" />
            <circle className="arc" cx="8" cy="8" r="6" />
          </svg>
          {running} running
        </button>
        {shownEnd.map((item) => (
          <Item key={item.text} item={item} />
        ))}
        <Sep />
        {isolation === undefined ? (
          <button
            className="sb-item"
            type="button"
            aria-disabled="true"
            title="Sandbox: not yet available, the server does not report it"
          >
            <Icon name="lock" />
            Sandbox: not reported
          </button>
        ) : (
          <Item item={{ ...isolation, icon: "lock" }} />
        )}
      </div>
    </footer>
  );
}
