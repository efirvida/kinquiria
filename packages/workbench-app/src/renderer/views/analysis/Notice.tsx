import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { Icon, type IconName } from "../../ui/Icon";
import type { DocumentKind } from "./kinds";

/** What that line says: one thing at a time, the most pressing first. */
export type NoticeKind = "failure" | "conflict" | "no-environment" | "stopped";

/** The box of that line: an icon, what happens, and what can be done. */
export function NoticeLine({
  of,
  icon,
  look = "",
  title,
  alert = false,
  children,
  actions,
}: {
  of: DocumentKind;
  icon: IconName;
  look?: string;
  title?: string | undefined;
  alert?: boolean;
  children: ReactNode;
  actions?: ReactNode;
}) {
  const { t } = useLingui();
  return (
    <section
      id="nb-notice"
      className={`notice${look}`}
      aria-label={of === "script" ? t`About this script` : t`About this notebook`}
      role={alert ? "alert" : undefined}
    >
      <Icon name={icon} />
      <div className="conflict-body">
        {title !== undefined && <h3 className="conflict-title">{title}</h3>}
        {children}
        {actions !== undefined && <div className="card-actions">{actions}</div>}
      </div>
    </section>
  );
}

/** The line above the cells of a notebook (notebook.html, `#nb-notice`), or above the text of a script. */
export function Notice({
  of,
  kind,
  failure,
  idle,
  busy,
  onReload,
  onOverwrite,
  onRun,
  onCreate,
}: {
  of: DocumentKind;
  kind: NoticeKind;
  failure: string | undefined;
  /** The time without use after which the kernel stopped, in words. */
  idle: string;
  busy: boolean;
  onReload(): void;
  onOverwrite(): void;
  onRun: (() => void) | undefined;
  onCreate(): void;
}) {
  const { t } = useLingui();
  const script = of === "script";
  const line = (
    icon: IconName,
    look: string,
    title: string | undefined,
    text: ReactNode,
    actions?: ReactNode,
  ) => (
    <NoticeLine
      of={of}
      icon={icon}
      look={look}
      title={title}
      alert={kind === "failure" || kind === "conflict"}
      actions={actions}
    >
      <p>{text}</p>
    </NoticeLine>
  );
  if (kind === "failure") return line("alert", " is-error", undefined, failure);
  if (kind === "conflict")
    return line(
      "alert",
      " is-warn conflict",
      t`The file changed outside the application`,
      script ? (
        <Trans>
          Your text is still here and has not been saved. The file does not run until you choose.
        </Trans>
      ) : (
        <Trans>
          Your text is still here and has not been saved. Cells do not run until you choose.
        </Trans>
      ),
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
      script ? (
        <Trans>You can read and write, but the file cannot run yet.</Trans>
      ) : (
        <Trans>You can read and write, but cells cannot run yet.</Trans>
      ),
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
    script ? (
      <Trans>
        Its variables are gone; the text and the console are here. The next run starts it again,
        from a clean start.
      </Trans>
    ) : (
      <Trans>
        Its variables are gone; the text and the outputs are here. The next run starts it again,
        from a clean start.
      </Trans>
    ),
    <button
      className="btn btn-sm"
      type="button"
      disabled={onRun === undefined}
      onClick={() => onRun?.()}
    >
      {script ? <Trans>Run the file</Trans> : <Trans>Run all</Trans>}
    </button>,
  );
}
