// biome-ignore-all lint/a11y: the mockup draws these controls with ARIA roles on generic elements, and the parity gate pins that markup
import { useId } from "react";
import { Icon } from "../../ui/Icon";
import type { ConfirmFacts, ToolTask } from "./latex-model";

/**
 * The cards a tool the application fetches and keeps goes through: the confirmation, the download in progress, a download that
 * failed and one that could not start for want of a network (settings-latex.html #confirm, #fetching, #failed, #offline, and the
 * same four of the grammar section). Tectonic and LTeX+ draw the same markup; each says its own words and what it does next.
 */

/** The first card of every state: the icon, the heading and what it says of the state. */
export function StatusTop({
  title,
  headingRef,
  icon = "hammer",
  action,
  children,
}: {
  title: string;
  headingRef?: React.Ref<HTMLHeadingElement>;
  icon?: "hammer" | "download" | "link-off" | "pencil";
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="status-top">
      <span className="status-ico">
        <Icon name={icon} size="lg" />
      </span>
      <div className="grow">
        <h3 className="row-title" tabIndex={-1} ref={headingRef}>
          {title}
        </h3>
        {children}
      </div>
      {action}
    </div>
  );
}

/** The confirmation: from where, how much, how big on disk, where it is kept, then what the tool needs the person to know. */
export function ConfirmCard({
  title,
  facts,
  headingRef,
  confirmLabel,
  onCancel,
  onConfirm,
  children,
}: {
  title: string;
  facts: ConfirmFacts;
  headingRef: React.Ref<HTMLHeadingElement>;
  confirmLabel: string;
  onCancel(): void;
  onConfirm(): void;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <section className="dialog is-inline" role="group" aria-labelledby={id}>
        <div className="dialog-head">
          <Icon name="download" size="lg" />
          <div>
            <h3 className="dialog-title" id={id} tabIndex={-1} ref={headingRef}>
              {title}
            </h3>
            <p className="dialog-note">Nothing is downloaded until you confirm.</p>
          </div>
        </div>
        <dl className="facts">
          <div>
            <dt>From</dt>
            <dd>
              <span className="mono">{facts.from}</span>
            </dd>
          </div>
          <div>
            <dt>Download</dt>
            <dd className="tnum">{facts.download}</dd>
          </div>
          <div>
            <dt>On disk</dt>
            <dd className="tnum">{facts.onDisk}</dd>
          </div>
          <div>
            <dt>Kept in</dt>
            <dd>
              The app data folder, in <span className="mono">{facts.keptIn}</span>
            </dd>
          </div>
        </dl>
        {children}
        <div className="dialog-actions">
          <button className="btn" type="button" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn btn-main" type="button" onClick={onConfirm}>
            <Icon name="download" />
            {confirmLabel}
          </button>
        </div>
      </section>
    </div>
  );
}

/** The bytes the server counted, and a way to stop. */
export function FetchingCard({
  title,
  label,
  view,
  headingRef,
  onCancel,
}: {
  title: string;
  /** The progress bar's accessible name. */
  label: string;
  view: { percent: number; text: string; valueText: string };
  headingRef: React.Ref<HTMLHeadingElement>;
  onCancel(): void;
}) {
  return (
    <div>
      <div className="card status-card">
        <StatusTop
          title={title}
          headingRef={headingRef}
          icon="download"
          action={
            <button className="btn btn-main" type="button" onClick={onCancel}>
              Cancel download
            </button>
          }
        >
          <p className="st is-on">
            <Icon name="loader" className="spin" />
            Downloading
          </p>
        </StatusTop>
        <div className="tool-prog lx-gap">
          <span
            className="progress"
            role="progressbar"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={view.percent}
            aria-valuetext={view.valueText}
          >
            <span style={{ width: `${view.percent}%` }} />
          </span>
          <span className="tnum">{view.percent}%</span>
        </div>
        <p className="meta lx-gap" role="status">
          {view.text}
        </p>
      </div>
    </div>
  );
}

/** The reason the server gave; nothing half-installed is used. */
export function FailedCard({
  title,
  reason,
  closing,
  other,
  headingRef,
  onRetry,
  onOther,
}: {
  title: string;
  reason: string;
  /** What is true now that nothing was installed. */
  closing: string;
  /** The label of the second button: where the person goes instead. */
  other: string;
  headingRef: React.Ref<HTMLHeadingElement>;
  onRetry(): void;
  onOther(): void;
}) {
  return (
    <div>
      <div className="card status-card">
        <StatusTop title={title} headingRef={headingRef} icon="download">
          <p className="st is-error" role="alert">
            <Icon name="alert" />
            Download failed
          </p>
        </StatusTop>
        <p className="lx-gap">{reason}</p>
        <p className="meta">{closing}</p>
        <div className="card-actions">
          <button className="btn btn-main" type="button" onClick={onRetry}>
            <Icon name="refresh" />
            Try again
          </button>
          <button className="btn" type="button" onClick={onOther}>
            {other}
          </button>
        </div>
      </div>
    </div>
  );
}

/** The host could not be reached at all: nothing was started. `children` is what the mockup says is still possible. */
export function OfflineCard({
  host,
  tool,
  other,
  headingRef,
  onRetry,
  onOther,
  children,
}: {
  host: string;
  /** The tool's name as the sentence says it: "Tectonic", "LTeX+". */
  tool: string;
  other: string;
  headingRef: React.Ref<HTMLHeadingElement>;
  onRetry(): void;
  onOther(): void;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="card status-card">
        <StatusTop title="No network connection" headingRef={headingRef} icon="link-off">
          <p className="st is-off" role="status">
            <Icon name="link-off" />
            Offline
          </p>
        </StatusTop>
        <p className="lx-gap">
          The application cannot reach {host}, so it cannot download {tool} now. Nothing was
          started.
        </p>
        {children}
        <div className="card-actions">
          <button className="btn btn-main" type="button" onClick={onRetry}>
            <Icon name="refresh" />
            Try again
          </button>
          <button className="btn" type="button" onClick={onOther}>
            {other}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Whether a fetch of this task is still going. */
export const fetching = (task: ToolTask | undefined) =>
  task !== undefined && (task.state === "queued" || task.state === "running");
