import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { Icon } from "../../ui/Icon";
import { type TabSpec, Tabs } from "../../ui/Tabs";
import { DockAgent } from "../agent/DockAgent";

export type DockTab = "agent" | "claim";

/** The dock of Claims and of its open problems (ledger.html, problems.html): what is selected, and the agent on it. */
export function LedgerDock({
  name,
  about,
  context,
  hint,
  shown,
  onShow,
  children,
}: {
  /** What the details are of. */
  name: string;
  about: string;
  /** What the agent is told the question is about. */
  context: string | undefined;
  hint: string;
  shown: DockTab;
  onShow(tab: DockTab): void;
  children: ReactNode;
}) {
  const { t } = useLingui();
  const tabs: readonly TabSpec<DockTab>[] = [
    { id: "agent", label: t`Agent`, icon: "sparkle" },
    { id: "claim", label: t`Details`, icon: "target" },
  ];
  return (
    <aside className="dock" aria-label={t`Dock`}>
      <Tabs<DockTab>
        prefix=""
        label={t`Dock panels`}
        tabs={tabs}
        selected={shown}
        onSelect={onShow}
      />
      <div
        className="dock-body"
        role="tabpanel"
        id="panel-claim"
        aria-labelledby="tab-claim"
        hidden={shown !== "claim"}
      >
        <section
          className="dock-scroll"
          id="detail"
          aria-label={name}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
          tabIndex={0}
        >
          {children}
        </section>
      </div>
      <div
        className="dock-body"
        role="tabpanel"
        id="panel-agent"
        aria-labelledby="tab-agent"
        hidden={shown !== "agent"}
      >
        <DockAgent
          label={t`Agent conversation`}
          inBox
          about={
            <p className="lg-about">
              <Trans>
                About <b>{about}</b>
              </Trans>
            </p>
          }
          context={context}
        >
          <div className="msg msg-agent">
            <div className="msg-head">
              <Icon name="sparkle" />
              {t`Agent`}
            </div>
            <div className="msg-body">
              <p>{hint}</p>
            </div>
          </div>
        </DockAgent>
      </div>
    </aside>
  );
}
