import { Icon } from "../../ui/Icon";
import { NOTHING_RUNNING, notAvailable } from "./controls";

/** The notebook's actions above the cells, as the mockup draws them, after the path and Save the view already had. */
export function Toolbar({
  path,
  dirty,
  saving,
  runs,
  kernel,
  interruptible,
  runAllBlocked,
  restartBlocked,
  onSave,
  onRunAll,
  onInterrupt,
  onRestart,
  onAdd,
  onClearAll,
}: {
  path: string;
  dirty: boolean;
  saving: boolean;
  runs: { run: number; code: number };
  /** The kernel in one line; the chip says it. */
  kernel: string | undefined;
  interruptible: boolean;
  /** Why Run all cannot run now, in words; nothing when it can. */
  runAllBlocked: string | undefined;
  /** Why Restart cannot act now, in words; nothing when it can. */
  restartBlocked: string | undefined;
  onSave(): void;
  onRunAll(): void;
  onInterrupt(): void;
  onRestart(): void;
  onAdd(kind: "code" | "markdown"): void;
  onClearAll(): void;
}) {
  return (
    <div className="nb-toolbar" role="toolbar" aria-label="Notebook actions">
      <span className="nb-path">{path}</span>
      {dirty && (
        <span className="mod-dot" title="Unsaved changes" role="img" aria-label="Unsaved changes" />
      )}
      <button
        className="btn btn-sm btn-primary"
        type="button"
        disabled={!dirty || saving}
        onClick={onSave}
      >
        <Icon name="check" />
        Save
      </button>
      <span className="tb-sep" aria-hidden="true" />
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
