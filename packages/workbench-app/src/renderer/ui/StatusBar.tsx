import { Icon, type IconName } from "./Icon";

export interface StatusItem {
  icon: IconName;
  text: string;
  title: string;
}

const Sep = () => <span className="sb-sep" aria-hidden="true" />;

/**
 * The mockups' status bar: icon buttons. `connection` stays a `role="status"` item so a reader
 * hears when the link to the server changes; the rest are the view's own items.
 */
export function StatusBar({
  connection,
  items,
}: {
  connection: { state: "connected" | "failed" | "connecting"; text: string };
  items: readonly StatusItem[];
}) {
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
            <button className="sb-item" type="button" title={item.title}>
              <Icon name={item.icon} />
              {item.text}
            </button>
          </span>
        ))}
        {!items.some((item) => item.icon === "cpu") && (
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
        )}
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
      </div>
      <div>
        <button
          className="sb-item"
          type="button"
          aria-disabled="true"
          title="Sandbox: not reported by the server yet"
        >
          <Icon name="lock" />
          Sandbox: not reported
        </button>
      </div>
    </footer>
  );
}
