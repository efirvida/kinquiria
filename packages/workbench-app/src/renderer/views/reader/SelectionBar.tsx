import { Trans, useLingui } from "@lingui/react/macro";
import { Icon } from "../../ui/Icon";
import { type BesideActions, BesideBar, NoteButton } from "./BesideBar";

/** What to do with the text that is selected (reader.html #selection). */
export function SelectionBar({
  onHighlight,
  onNote,
  ...actions
}: BesideActions & { onHighlight(): void }) {
  const { t } = useLingui();
  return (
    <BesideBar
      id="rd-sel"
      name={t`Selected text`}
      more={t`More for the selected text`}
      keepsSelection
      {...actions}
    >
      <button className="btn btn-ghost btn-sm" type="button" onClick={onHighlight}>
        <Icon name="highlighter" />
        <Trans>Highlight</Trans>
      </button>
      <NoteButton onNote={onNote} />
    </BesideBar>
  );
}
