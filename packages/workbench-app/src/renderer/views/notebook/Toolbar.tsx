import { Icon } from "../../ui/Icon";
import { NOTHING_RUNNING, notAvailable } from "./controls";

/** The notebook's actions above the cells, as the mockup draws them. A person saves with Ctrl+S or ⌘S (ADR-0033 decision 5). */
export function Toolbar({
  runs,
  kernel,
  interruptible,
  runAllBlocked,
  restartBlocked,
  onRunAll,
  onInterrupt,
  onRestart,
  onAdd,
  onClearAll,
}: {
  runs: { run: number; code: number };
  /** The kernel in one line; the chip says it. */
  kernel: string | undefined;
  interruptible: boolean;
  /** Why Run all cannot run now, in words; nothing when it can. */
  runAllBlocked: string | undefined;
  /** Why Restart cannot act now, in words; nothing when it can. */
  restartBlocked: string | undefined;
  onRunAll(): void;
  onInterrupt(): void;
  onRestart(): void;
  onAdd(kind: "code" | "markdown"): void;
  onClearAll(): void;
}) {
  return (
    <div className="nb-toolbar" role="toolbar" aria-label="Notebook actions">
      <button
        className="btn btn-sm"
        type="button"
        {...(runAllBlocked === undefined ? { onClick: onRunAll } : notAvailable(runAllBlocked))}
      >
        <Icon name="play" />
        Run all
      </button>
      <button
        className="btn btn-sm btn-icon btn-ghost"
        type="button"
        aria-label="Interrupt kernel"
        title={interruptible ? "Interrupt kernel" : NOTHING_RUNNING}
        disabled={!interruptible}
        aria-disabled={!interruptible || undefined}
        onClick={onInterrupt}
      >
        <Icon name="square" />
      </button>
      <button
        className="btn btn-sm btn-icon btn-ghost"
        type="button"
        aria-label="Restart kernel"
        title={restartBlocked === undefined ? "Restart kernel" : undefined}
        {...(restartBlocked === undefined ? { onClick: onRestart } : notAvailable(restartBlocked))}
      >
        <Icon name="refresh" />
      </button>
      <span className="tb-sep" aria-hidden="true" />
      <button className="btn btn-sm btn-ghost" type="button" onClick={() => onAdd("code")}>
        <Icon name="plus" />
        Code
      </button>
      <button className="btn btn-sm btn-ghost" type="button" onClick={() => onAdd("markdown")}>
        <Icon name="plus" />
        Markdown
      </button>
      <button className="btn btn-sm btn-ghost" type="button" onClick={onClearAll}>
        <Icon name="eye-off" />
        Clear outputs
      </button>
      <span className="grow" />
      <span className="meta tnum">
        {runs.run} of {runs.code} code cells run
      </span>
      <span className="tb-sep" aria-hidden="true" />
      <span
        className="chip"
        title={kernel === undefined ? undefined : "Kernel attached to this notebook"}
      >
        <span className="kdot" aria-hidden="true" />
        {kernel}
      </span>
    </div>
  );
}
