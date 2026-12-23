import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { Tabs } from "../../ui/Tabs";
import type { Draft } from "../agent/AskBox";
import { PlaceAgent } from "../agent/PlaceAgent";
import type { Offer } from "../agent/remember-rows";
import type { Plot } from "./plots";
import { ResultsPanel } from "./ResultsPanel";
import { notebookName } from "./types";
import type { Whereabouts } from "./words";

export type DockTab = "agent" | "results";

/** The dock of a notebook (notebook.html): the agent, and the results of the kernel. Both stay as they are while the other shows. */
export function NotebookDock({
  path,
  cell,
  notRun,
  state,
  plots,
  onPlot,
  tab,
  onTab,
  draft,
  onAsked,
}: {
  path: string | undefined;
  /** One-based place of the selected cell. */
  cell: number | undefined;
  /** Cells the agent wrote and nobody has run: its tab says how many. */
  notRun: number;
  state: Whereabouts;
  plots: readonly Plot[];
  onPlot(plot: Plot): void;
  tab: DockTab;
  onTab(tab: DockTab): void;
  draft: Draft | undefined;
  onAsked(offer: Offer | undefined): void;
}) {
  const { t } = useLingui();
  const name = notebookName(path ?? "");
  return (
    <aside className="dock an-dock" aria-label={t`Dock`}>
      <Tabs<DockTab>
        prefix="dock"
        label={t`Dock panels`}
        tabs={[
          {
            id: "agent",
            label: t`Agent`,
            icon: "sparkle",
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
          <PlaceAgent
            key={path}
            placeholder={t`Ask about this notebook`}
            about={cell === undefined ? name : t`Cell ${cell} of ${name}`}
            subject={`About the notebook ${path}${cell === undefined ? "" : `, cell ${cell}`}`}
            draft={draft}
            onAsked={onAsked}
          />
        )}
      </div>
      {tab === "results" && (
        <ResultsPanel key={path} path={path} state={state} plots={plots} onPlot={onPlot} />
      )}
    </aside>
  );
}
