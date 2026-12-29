import { useLingui } from "@lingui/react/macro";
import { Icon } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import type { Whereabouts } from "../notebook/words";

/** The parts that the toolbars of a script and of a notebook have in common (analysis.html, notebook.html). */
type Items = () => readonly MenuRow[];

/** Runs everything, and beside it the other ways to run. */
export function RunSplit({
  label,
  title,
  blocked,
  items,
  onRun,
}: {
  label: string;
  title: string;
  /** Why it cannot run now, in words; nothing when it can. */
  blocked: string | undefined;
  items: Items;
  onRun(): void;
}) {
  const { t } = useLingui();
  return (
    <div className="btn-split">
      <button
        className="btn btn-primary btn-sm"
        type="button"
        disabled={blocked !== undefined}
        title={blocked ?? title}
        onClick={onRun}
      >
        <Icon name="play" />
        {label}
      </button>
      <div className="menu-anchor">
        <MenuButton
          commands={t`Analysis`}
          look="analysis"
          className="btn btn-primary btn-sm btn-icon"
          label={t`Ways to run`}
          name={t`Ways to run`}
          title={t`Ways to run`}
          rows={items}
        >
          <Icon name="chevron-down" size="sm" />
        </MenuButton>
      </div>
    </div>
  );
}

/** Where the code runs and what it does now, in one line, with what can be done about it. */
export function WhereButton({
  state,
  text,
  items,
}: {
  state: Whereabouts;
  text: string;
  items: Items;
}) {
  const { t } = useLingui();
  return (
    <MenuButton
      commands={t`Analysis`}
      look="analysis"
      className="btn btn-sm btn-ghost"
      label={t`Where this runs`}
      title={t`Where this runs`}
      rows={items}
    >
      <span
        className={`kdot${state === "running" || state === "waiting" ? " is-busy" : state === "idle" ? "" : " is-off"}`}
      />
      <span className="where-text">{text}</span> <Icon name="chevron-down" size="sm" />
    </MenuButton>
  );
}

export function MoreButton({ items }: { items: Items }) {
  const { t } = useLingui();
  return (
    <MenuButton
      commands={t`Analysis`}
      look="analysis"
      className="btn btn-sm btn-ghost btn-icon"
      label={t`More`}
      name={t`More`}
      title={t`More`}
      rows={items}
    >
      <Icon name="more" />
    </MenuButton>
  );
}
