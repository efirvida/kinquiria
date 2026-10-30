import { Icon, type IconName } from "./Icon";

export interface StatusItem {
  icon: IconName;
  text: string;
  title: string;
  disabled?: boolean;
}

const Sep = () => <span className="sb-sep" aria-hidden="true" />;

/**
 * The mockups' status bar: icon buttons. `connection` stays a `role="status"` item so a reader
 * hears when the link to the server changes; the rest are the view's own items.
 */
export function StatusBar({
  connection,
  items,
  running = 0,
  environmentFirst = false,
}: {
  connection: { state: "connected" | "failed" | "connecting"; text: string };
  items: readonly StatusItem[];
  /** Tasks that are running now (`tasks.list`), shown at the right like the mockups' Tasks indicator. */
  running?: number;
  /** The Settings mockups list the environment before the kernel; every other mockup the reverse. */
  environmentFirst?: boolean;
}) {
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
  const environment = (
    <>
      <Sep />
      <button
        className="sb-item"
        type="button"
        aria-disabled="true"
        title="Environment: not yet available"
      >
        <Icon name="box" />
        No environment
      </button>
    </>
  );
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
        {items.map((item) => (
          <span key={item.text} className="sb-group">
            <Sep />
            <button
              className="sb-item"
              type="button"
              aria-disabled={item.disabled || undefined}
              title={item.title}
            >
              <Icon name={item.icon} />
              {item.text}
            </button>
          </span>
        ))}
        {environmentFirst && environment}
        {!items.some((item) => item.icon === "cpu") && kernel}
        {!environmentFirst && environment}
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
        <Sep />
        <button
          className="sb-item"
          type="button"
          aria-disabled="true"
          title="Sandbox: not yet available, the server does not report it"
        >
          <Icon name="lock" />
          Sandbox: not reported
        </button>
      </div>
    </footer>
  );
}
