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
            {WORDS[state]}
          </span>
        )}
      </div>
      <dl className="kernel-list">
        <div>
          <dt>Environment</dt>
          {info?.environment === undefined ? (
            <dd title={NOT_REPORTED}>Not reported</dd>
          ) : (
            <dd title="No scientific environment: the cells use the host toolchain only">
              {info.environment}
            </dd>
          )}
        </div>
        <div>
          <dt>Lockfile</dt>
          <dd className="mono" title={NOT_REPORTED}>
            Not reported
          </dd>
        </div>
        <div>
          <dt>Python</dt>
          {info?.python === undefined ? (
            <dd title={NOT_REPORTED}>Not reported</dd>
          ) : (
            <dd className="tnum">{info.python}</dd>
          )}
        </div>
        <div>
          <dt>Sandbox</dt>
          <dd>
            {info?.sandboxed === undefined ? (
              <span className="sandbox" title={NOT_REPORTED}>
                <Icon name="lock" />
                Not reported
              </span>
            ) : (
              <span
                className="sandbox"
                title="Cells run with your own rights; nothing isolates them (ADR-0044)"
              >
                <Icon name="lock" />
                {info.sandboxed ? "Sandboxed" : "Not sandboxed"}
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
          title={interruptible ? "Interrupt the running cell" : NOTHING_RUNNING}
          onClick={onInterrupt}
        >
          <Icon name="square" />
          Interrupt
        </button>
        <button
          className="btn btn-sm"
          type="button"
          title={restartBlocked === undefined ? "Restart the kernel" : undefined}
          {...(restartBlocked === undefined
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
