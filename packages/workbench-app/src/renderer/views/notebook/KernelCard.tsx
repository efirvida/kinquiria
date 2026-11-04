import { Icon } from "../../ui/Icon";
import type { KernelState } from "./chrome";
import { NOTHING_RUNNING, notAvailable } from "./controls";
import type { KernelInfo } from "./types";

const WORDS: Record<KernelState, string> = { idle: "Idle", running: "Running", none: "No kernel" };

/** A value the server does not report: said so, with the reason as the title (ADR-0043). */
const NOT_REPORTED = "Not yet available: the server does not report it";

/** The open notebook's kernel, as the mockup draws it; what `notebook.read` does not tell is "Not reported". */
export function KernelCard({
  info,
  state,
  interruptible,
  restartBlocked,
  onInterrupt,
  onRestart,
}: {
  /** What the server says the kernel is: its Python, where it runs and whether it is isolated. */
  info: KernelInfo | undefined;
  state: KernelState | undefined;
  interruptible: boolean;
  /** Why Restart cannot act now, in words; nothing when it can. */
  restartBlocked: string | undefined;
  onInterrupt(): void;
  onRestart(): void;
}) {
  const none = info?.needsEnvironment === true;
  const NO_ENVIRONMENT = "No environment: create one first";
  return (
    <section className="card kernel-card" aria-labelledby="kernel-title">
      <div className="kernel-head">
        <Icon name="cpu" />
        <h3 className="card-title" id="kernel-title">
          Kernel
        </h3>
        {state !== undefined && (
          <span className="chip kernel-state">
            <span className="kdot" aria-hidden="true" />
            {none ? "No environment" : WORDS[state]}
          </span>
        )}
      </div>
      <dl className="kernel-list">
        <div>
          <dt>Environment</dt>
          {none ? (
            <dd>None yet</dd>
          ) : info?.environment === undefined ? (
            <dd title={NOT_REPORTED}>Not reported</dd>
          ) : (
            <dd title="No scientific environment: the cells use the host toolchain only">
              {info.environment}
            </dd>
          )}
        </div>
        <div>
          <dt>Lockfile</dt>
          {none ? (
            <dd className="muted">Created with the environment</dd>
          ) : info?.lockfile === undefined ? (
            <dd className="mono" title={NOT_REPORTED}>
              Not reported
            </dd>
          ) : (
            <dd className="mono" title="First 8 characters of the sha256 of pixi.lock">
              {info.lockfile}
            </dd>
          )}
        </div>
        <div>
          <dt>Python</dt>
          {none ? (
            <dd className="muted">Not available</dd>
          ) : info?.python === undefined ? (
            <dd title={NOT_REPORTED}>Not reported</dd>
          ) : (
            <dd className="tnum">{info.python}</dd>
          )}
        </div>
        <div>
          <dt>Sandbox</dt>
          <dd>
            {none || info?.sandboxed === false ? (
              <span
                className="sandbox"
                title="Environment only: commands run in their conda environment with no OS sandbox"
              >
                Environment only, no OS sandbox
              </span>
            ) : info?.sandboxed === undefined ? (
              <span className="sandbox" title={NOT_REPORTED}>
                <Icon name="lock" />
                Not reported
              </span>
            ) : (
              <span className="sandbox is-ok" title="Isolated from the rest of the machine">
                <Icon name="lock" />
                Sandboxed
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>Started</dt>
          <dd className="tnum" title={NOT_REPORTED}>
            Not reported
          </dd>
        </div>
      </dl>
      <div className="card-actions">
        <button
          className="btn btn-sm"
          type="button"
          disabled={!interruptible}
          aria-disabled={!interruptible || undefined}
          title={
            none ? NO_ENVIRONMENT : interruptible ? "Interrupt the running cell" : NOTHING_RUNNING
          }
          onClick={onInterrupt}
        >
          <Icon name="square" />
          Interrupt
        </button>
        <button
          className="btn btn-sm"
          type="button"
          title={restartBlocked === undefined && !none ? "Restart the kernel" : undefined}
          {...(none
            ? { disabled: true, "aria-disabled": true, title: NO_ENVIRONMENT }
            : restartBlocked === undefined
              ? { onClick: onRestart }
              : notAvailable(restartBlocked))}
        >
          <Icon name="refresh" />
          Restart
        </button>
      </div>
    </section>
  );
}
