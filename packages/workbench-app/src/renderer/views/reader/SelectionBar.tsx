import { Trans, useLingui } from "@lingui/react/macro";
import { Icon } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import { type Under, useBeside } from "./Beside";

/** What to do with the text that is selected (reader.html #selection). */
export function SelectionBar({
  under,
  rows,
  onHighlight,
  onNote,
  onAsk,
}: {
  under: Under;
  rows(): readonly MenuRow[];
  onHighlight(): void;
  onNote(): void;
  onAsk(): void;
}) {
  const { t } = useLingui();
  const { box, style } = useBeside<HTMLDivElement>(under);
  return (
    // Pressing the bar must not take the selection away.
    <div
      ref={box}
      className="sel-bar rd-sel"
      id="rd-sel"
      role="toolbar"
      aria-label={t`Selected text`}
      style={style}
      onMouseDown={(event) => event.preventDefault()}
    >
      <button className="btn btn-ghost btn-sm" type="button" onClick={onHighlight}>
        <Icon name="highlighter" />
        <Trans>Highlight</Trans>
      </button>
      <button className="btn btn-ghost btn-sm" type="button" onClick={onNote}>
        <Icon name="sticky-note" />
        <Trans>Note</Trans>
      </button>
      <button className="btn btn-ghost btn-sm" type="button" onClick={onAsk}>
        <Icon name="sparkle" className="ico-agent" />
        <Trans>Ask the agent</Trans>
      </button>
      <MenuButton
        align="start"
        className="btn btn-ghost btn-icon btn-sm"
        label={t`More for the selected text`}
        name={t`More for the selected text`}
        title={t`More`}
        rows={rows}
      >
        <Icon name="more" />
      </MenuButton>
    </div>
  );
}
