import type { WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { BridgeProvider, useBridge } from "../../bridge/bridge";
import { Tabs } from "../../ui/Tabs";
import type { Draft } from "../agent/AskBox";
import { PlaceAgent } from "../agent/PlaceAgent";
import type { Offer } from "../agent/remember-rows";

export type DockTab = "agent" | "results";

/** The dock of a script or a notebook (analysis.html, notebook.html): the agent, and the results of the kernel. Both stay as they are while the other shows. */
export function Dock({
  path,
  placeholder,
  about,
  here,
  subject,
  notRun = 0,
  tab,
  onTab,
  draft,
  onAsked,
  bridge,
  children,
}: {
  path: string | undefined;
  placeholder: string;
  /** What a question is about, for the person and for the agent. */
  about: string;
  /** The same in fewer words, where the page already says which file it is. */
  here?: string | undefined;
  subject: string;
  /** Cells the agent wrote and nobody has run: its tab says how many. */
  notRun?: number;
  tab: DockTab;
  onTab(tab: DockTab): void;
  draft: Draft | undefined;
  onAsked?(offer: Offer | undefined): void;
  /** The one of the project, where the page is of a folder of another computer: the conversations are of the project. */
  bridge?: WorkbenchBridge | undefined;
  /** The Results. */
  children: ReactNode;
}) {
  const { t } = useLingui();
  const own = useBridge();
  return (
    <aside className="dock an-dock" aria-label={t`Dock`}>
      <Tabs<DockTab>
        prefix="dock"
        label={t`Dock panels`}
        tabs={[
          {
            id: "agent" as const,
            label: t`Agent`,
            icon: "sparkle" as const,
            count: notRun,
            countTitle: plural(notRun, {
              one: "# cell of the agent has not run",
              other: "# cells of the agent have not run",
            }),
          },
          { id: "results", label: t`Results`, icon: "table" },
        ]}
        selected={tab}
        onSelect={onTab}
      />
      {/* The conversation goes on while Results shows: the agent may ask, and its question must be found again. */}
      <div
        className="dock-body"
        role="tabpanel"
        id="panel-dock-agent"
        aria-labelledby="tab-dock-agent"
        hidden={tab !== "agent"}
      >
        {path !== undefined && (
          <BridgeProvider value={bridge ?? own}>
            <PlaceAgent
              key={path}
              placeholder={placeholder}
              about={about}
              here={here}
              subject={subject}
              draft={draft}
              {...(onAsked === undefined ? {} : { onAsked })}
            />
          </BridgeProvider>
        )}
      </div>
      {tab === "results" && children}
    </aside>
  );
}
