import { Trans } from "@lingui/react/macro";
import { type ReactNode, useId } from "react";
import { Icon } from "./Icon";

/**
 * Asks which text stays when a document with text that is not saved was changed by another program (notes.html #conflict).
 * `children` is what differs, for a text short enough to show it (settings-project.html #conflict).
 */
export function ChangedOutside({
  title,
  body,
  busy,
  onMine,
  onOther,
  children,
}: {
  title: string;
  body: string;
  /** The answer is being carried out. */
  busy: boolean;
  onMine(): void;
  onOther(): void;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <section className="np-notice is-warn" aria-labelledby={id} role="alert">
      <Icon name="alert" />
      <div>
        <h2 id={id}>{title}</h2>
        <p>{body}</p>
        {children}
        <div className="ref-actions">
          <button className="btn btn-sm btn-primary" type="button" disabled={busy} onClick={onMine}>
            <Trans>Keep mine</Trans>
          </button>
          <button className="btn btn-sm" type="button" disabled={busy} onClick={onOther}>
            <Trans>Use the other one</Trans>
          </button>
        </div>
      </div>
    </section>
  );
}

/** Text that is not on disk yet, and the keys that keep it. */
export function NotSaved() {
  return (
    <span className="st st-sm is-off">
      <span className="mod-dot" aria-hidden="true" />
      <Trans>Not saved · Ctrl+S</Trans>
    </span>
  );
}
