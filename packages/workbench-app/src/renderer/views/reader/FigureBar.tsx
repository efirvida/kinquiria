import { Trans, useLingui } from "@lingui/react/macro";
import { Icon } from "../../ui/Icon";
import { type MenuAction, MenuButton } from "../../ui/Menu";
import { type BesideActions, BesideBar, NoteButton } from "./BesideBar";

/** What to do with the figure, the table or the equation that is chosen (reader.html #figure). It is not text: it has its own bar. */
export function FigureBar({
  name,
  focused,
  extract,
  onNote,
  onMark,
  ...actions
}: BesideActions & {
  name: string;
  /** It was chosen in the contents, with the keyboard or not: the keyboard goes on here. */
  focused: boolean;
  /** What it can be read as: one button when what was found there says it, a menu when the person has to. */
  extract: readonly MenuAction[];
  onMark(): void;
}) {
  const { t } = useLingui();
  return (
    <BesideBar
      id="rd-figure"
      name={name}
      more={t`More for this figure`}
      focused={focused}
      {...actions}
    >
      {extract.length === 1 ? (
        extract.map(({ label, icon, run }) => (
          <button key={label} className="btn btn-ghost btn-sm" type="button" onClick={run}>
            <Icon name={icon ?? "table"} />
            {label}
          </button>
        ))
      ) : (
        <MenuButton
          commands={t`This figure`}
          align="start"
          className="btn btn-ghost btn-sm"
          label={t`Extract as`}
          rows={() => extract}
        >
          <Icon name="table" />
          <Trans>Extract…</Trans>
        </MenuButton>
      )}
      <NoteButton onNote={onNote} />
      <button className="btn btn-ghost btn-sm" type="button" onClick={onMark}>
        <Icon name="image" />
        <Trans>Mark</Trans>
      </button>
    </BesideBar>
  );
}
