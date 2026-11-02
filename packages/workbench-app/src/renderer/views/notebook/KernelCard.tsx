import { Icon } from "../../ui/Icon";
import type { KernelState } from "./chrome";
import { NOTHING_RUNNING, notBuilt } from "./controls";

const WORDS: Record<KernelState, string> = { idle: "Idle", running: "Running", none: "No kernel" };

/** A value the server does not report: said so, with the reason as the title (ADR-0043). */
const NOT_REPORTED = "Not yet available: the server does not report it";

/** The open notebook's kernel, as the mockup draws it; what `notebook.read` does not tell is "Not reported". */
export function KernelCard({
  state,
  interruptible,
  onInterrupt,
}: {
  state: KernelState | undefined;
  interruptible: boolean;
  onInterrupt(): void;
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
          <dd title={NOT_REPORTED}>Not reported</dd>
        </div>
        <div>
          <dt>Lockfile</dt>
          <dd className="mono" title={NOT_REPORTED}>
            Not reported
          </dd>
        </div>
        <div>
          <dt>Python</dt>
          <dd title={NOT_REPORTED}>Not reported</dd>
        </div>
        <div>
          <dt>Sandbox</dt>
          <dd>
            <span className="sandbox" title={NOT_REPORTED}>
              <Icon name="lock" />
              Not reported
            </span>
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
          {...notBuilt("restarting the kernel is not built yet")}
        >
          <Icon name="refresh" />
          Restart
        </button>
      </div>
    </section>
  );
}
