import { Trans, useLingui } from "@lingui/react/macro";
import { MenuButton, type MenuItem } from "../../ui/ContextMenu";
import { Icon } from "../../ui/Icon";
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
  menus: Record<"run" | "add" | "where" | "more", () => readonly MenuItem[]>;
  onRunAll(): void;
  onInterrupt(): void;
  onRestart(): void;
}) {
  const { t } = useLingui();
  return (
    <div className="toolbar" role="toolbar" aria-label={t`Notebook actions`}>
      <div className="btn-split">
        <button
          className="btn btn-primary btn-sm"
          type="button"
          disabled={runAllBlocked !== undefined}
          title={runAllBlocked ?? t`Run every cell, in order`}
          onClick={onRunAll}
        >
          <Icon name="play" />
          <Trans>Run all</Trans>
        </button>
        <div className="menu-anchor">
          <MenuButton
            className="btn btn-primary btn-sm btn-icon"
            menu={t`Ways to run`}
            label={t`Ways to run`}
            title={t`Ways to run`}
            items={menus.run}
          >
            <Icon name="chevron-down" size="sm" />
          </MenuButton>
        </div>
      </div>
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
        className="btn btn-sm btn-ghost"
        menu={t`Add a cell`}
        title={t`Add a cell`}
        items={menus.add}
      >
        <Icon name="plus" />
        <Trans>Cell</Trans> <Icon name="chevron-down" size="sm" />
      </MenuButton>
      <span className="grow" />
      <MenuButton
        className="btn btn-sm btn-ghost"
        menu={t`Where this runs`}
        title={t`Where this runs`}
        align="end"
        items={menus.where}
      >
        <span
          className={`kdot${state === "running" ? " is-busy" : state === "idle" ? "" : " is-off"}`}
        />
        <span className="where-text">{where}</span> <Icon name="chevron-down" size="sm" />
      </MenuButton>
      <MenuButton
        className="btn btn-sm btn-ghost btn-icon"
        menu={t`More`}
        label={t`More`}
        title={t`More`}
        align="end"
        items={menus.more}
      >
        <Icon name="more" />
      </MenuButton>
    </div>
  );
}
