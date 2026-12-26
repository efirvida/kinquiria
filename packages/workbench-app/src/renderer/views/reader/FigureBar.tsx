import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect } from "react";
import { AgentButton } from "../../ui/AgentModel";
import { Icon } from "../../ui/Icon";
import { type MenuAction, MenuButton, type MenuRow } from "../../ui/Menu";
import { type Under, useBeside } from "./Beside";

/** What to do with the figure, the table or the equation that is chosen (reader.html #figure). It is not text: it has its own bar. */
export function FigureBar({
  name,
  under,
  focused,
  extract,
  rows,
  onNote,
  onMark,
  onEvidence,
  notEvidence,
  onAsk,
}: {
  name: string;
  under: Under;
  /** It was chosen in the contents, with the keyboard or not: the keyboard goes on here. */
  focused: boolean;
  /** What it can be read as: one button when what was found there says it, a menu when the person has to. */
  extract: readonly MenuAction[];
  rows(): readonly MenuRow[];
  onNote(): void;
  onMark(): void;
  onEvidence(): void;
  /** Why nothing here can be evidence. */
  notEvidence: string | undefined;
  onAsk(): void;
}) {
  const { t } = useLingui();
  const { box, style } = useBeside<HTMLDivElement>(under);
  useEffect(() => {
    if (focused) box.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [focused, box]);
  return (
    <div
      ref={box}
      className="sel-bar rd-sel"
      id="rd-figure"
      role="toolbar"
      aria-label={name}
      style={style}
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
          align="start"
          className="btn btn-ghost btn-sm"
          label={t`Extract as`}
          rows={() => extract}
        >
          <Icon name="table" />
          <Trans>Extract…</Trans>
        </MenuButton>
      )}
      <button className="btn btn-ghost btn-sm" type="button" onClick={onNote}>
        <Icon name="sticky-note" />
        <Trans>Note</Trans>
      </button>
      <button className="btn btn-ghost btn-sm" type="button" onClick={onMark}>
        <Icon name="image" />
        <Trans>Mark</Trans>
      </button>
      <button
        className="btn btn-ghost btn-sm"
        type="button"
        aria-disabled={notEvidence !== undefined || undefined}
        title={notEvidence}
        onClick={() => notEvidence === undefined && onEvidence()}
      >
        <Icon name="target" />
        <Trans>Evidence…</Trans>
      </button>
      <AgentButton className="btn btn-ghost btn-sm" onClick={onAsk}>
        <Icon name="sparkle" className="ico-agent" />
        <Trans>Ask the agent</Trans>
      </AgentButton>
      <MenuButton
        align="start"
        className="btn btn-ghost btn-icon btn-sm"
        label={t`More for this figure`}
        name={t`More for this figure`}
        title={t`More`}
        rows={rows}
      >
        <Icon name="more" />
      </MenuButton>
    </div>
  );
}
