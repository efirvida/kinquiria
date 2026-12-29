import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect } from "react";
import { AgentButton } from "../../ui/AgentModel";
import { Icon } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import { type Under, useBeside } from "./Beside";

/** What a bar beside a selection does, whatever is selected. */
export interface BesideActions {
  under: Under;
  rows(): readonly MenuRow[];
  onNote(): void;
  onEvidence(): void;
  /** Why nothing here can be evidence. */
  notEvidence: string | undefined;
  onAsk(): void;
}

export const NoteButton = ({ onNote }: Pick<BesideActions, "onNote">) => (
  <button className="btn btn-ghost btn-sm" type="button" onClick={onNote}>
    <Icon name="sticky-note" />
    <Trans>Note</Trans>
  </button>
);

/** The bar beside what is chosen in the document: what is of its kind comes first, and evidence, the agent and the rest close it. */
export function BesideBar({
  id,
  name,
  more,
  focused = false,
  keepsSelection = false,
  children,
  under,
  rows,
  onEvidence,
  notEvidence,
  onAsk,
}: Omit<BesideActions, "onNote"> & {
  id: string;
  name: string;
  /** The name of its menu. */
  more: string;
  /** The keyboard goes on here. */
  focused?: boolean;
  /** Pressing the bar does not take the selection away. */
  keepsSelection?: boolean;
  children: ReactNode;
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
      id={id}
      role="toolbar"
      aria-label={name}
      style={style}
      onMouseDown={keepsSelection ? (event) => event.preventDefault() : undefined}
    >
      {children}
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
        label={more}
        name={more}
        title={t`More`}
        rows={rows}
      >
        <Icon name="more" />
      </MenuButton>
    </div>
  );
}
