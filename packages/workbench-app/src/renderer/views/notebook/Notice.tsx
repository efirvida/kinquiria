import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { Icon, type IconName } from "../../ui/Icon";

/** What the line above the cells says: one thing at a time, the most pressing first. */
export type NoticeKind = "failure" | "conflict" | "no-environment" | "stopped";

/** The line above the cells (notebook.html, `#nb-notice`). */
export function Notice({
  kind,
  failure,
  idle,
  busy,
  onReload,
  onOverwrite,
  onRunAll,
  onCreate,
}: {
  kind: NoticeKind;
  failure: string | undefined;
  /** The time without use after which the kernel stopped, in words. */
  idle: string;
  busy: boolean;
  onReload(): void;
  onOverwrite(): void;
  onRunAll: (() => void) | undefined;
  onCreate(): void;
}) {
  const { t } = useLingui();
  const line = (
    icon: IconName,
    look: string,
    title: string | undefined,
    text: ReactNode,
    actions?: ReactNode,
  ) => (
    <section
      id="nb-notice"
      className={`notice${look}`}
      aria-label={t`About this notebook`}
      role={kind === "failure" || kind === "conflict" ? "alert" : undefined}
    >
      <Icon name={icon} />
      <div className="conflict-body">
        {title !== undefined && <h3 className="conflict-title">{title}</h3>}
        <p>{text}</p>
        {actions !== undefined && <div className="card-actions">{actions}</div>}
      </div>
    </section>
  );
  if (kind === "failure") return line("alert", " is-error", undefined, failure);
  if (kind === "conflict")
    return line(
      "alert",
      " is-warn conflict",
      t`The file changed outside the application`,
      <Trans>
        Your text is still here and has not been saved. Cells do not run until you choose.
      </Trans>,
      <>
        <button className="btn btn-sm" type="button" disabled={busy} onClick={onReload}>
          <Trans>Reload theirs</Trans>
        </button>
        <button
          className="btn btn-sm btn-primary"
          type="button"
          disabled={busy}
          onClick={onOverwrite}
        >
          <Trans>Keep mine (overwrite)</Trans>
        </button>
      </>,
    );
  if (kind === "no-environment")
    return line(
      "info",
      "",
      t`This project has no environment`,
      <Trans>You can read and write, but cells cannot run yet.</Trans>,
      // biome-ignore lint/a11y/useValidAnchor: the mockup draws a link; it goes to another state of this page
      <a
        className="btn btn-sm"
        href="#/notebook"
        onClick={(event) => {
          event.preventDefault();
          onCreate();
        }}
      >
        <Trans>Create an environment…</Trans>
      </a>,
    );
  return line(
    "info",
    "",
    t`The kernel stopped after ${idle} without use`,
    <Trans>
      Its variables are gone; the text and the outputs are here. The next run starts it again, from
      a clean start.
    </Trans>,
    <button
      className="btn btn-sm"
      type="button"
      disabled={onRunAll === undefined}
      onClick={() => onRunAll?.()}
    >
      <Trans>Run all</Trans>
    </button>,
  );
}
