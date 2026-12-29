import { Trans, useLingui } from "@lingui/react/macro";
import { Icon } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import { MoreButton, RunSplit, WhereButton } from "../analysis/toolbar";
import type { Whereabouts } from "./words";

/** The notebook's actions above the cells (notebook.html): run, interrupt, restart, add; and at the right, where the code runs and the rest. */
export function Toolbar({
  state,
  where,
  runAllBlocked,
  restartBlocked,
  interruptible,
  menus,
  onRunAll,
  onInterrupt,
  onRestart,
}: {
  state: Whereabouts;
  /** Where the code runs and what it does now, in one line. */
  where: string;
  /** Why Run all cannot run now, in words; nothing when it can. */
  runAllBlocked: string | undefined;
  restartBlocked: string | undefined;
  interruptible: boolean;
  menus: Record<"run" | "add" | "where" | "more", () => readonly MenuRow[]>;
  onRunAll(): void;
  onInterrupt(): void;
  onRestart(): void;
}) {
  const { t } = useLingui();
  return (
    <div className="toolbar" role="toolbar" aria-label={t`Notebook actions`}>
      <RunSplit
        label={t`Run all`}
        title={t`Run every cell, in order`}
        blocked={runAllBlocked}
        items={menus.run}
        onRun={onRunAll}
      />
      <button
        className="btn btn-sm btn-ghost btn-icon"
        type="button"
        aria-label={t`Interrupt kernel`}
        title={interruptible ? t`Interrupt (I I)` : t`Interrupt (I I): nothing is running`}
        disabled={!interruptible}
        onClick={onInterrupt}
      >
        <Icon name="stop" />
      </button>
      <button
        className="btn btn-sm btn-ghost btn-icon"
        type="button"
        aria-label={t`Restart kernel`}
        title={restartBlocked ?? t`Restart (0 0)`}
        disabled={restartBlocked !== undefined}
        onClick={onRestart}
      >
        <Icon name="refresh" />
      </button>
      <MenuButton
        commands={t`Analysis`}
        look="analysis"
        className="btn btn-sm btn-ghost"
        label={t`Add a cell`}
        title={t`Add a cell`}
        rows={menus.add}
      >
        <Icon name="plus" />
        <Trans>Cell</Trans> <Icon name="chevron-down" size="sm" />
      </MenuButton>
      <span className="grow" />
      <WhereButton state={state} text={where} items={menus.where} />
      <MoreButton items={menus.more} />
    </div>
  );
}
