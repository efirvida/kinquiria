import type { ReactNode } from "react";
import { Icon } from "../../ui/Icon";
import { type TabSpec, Tabs } from "../../ui/Tabs";
import { Unavailable, unavailable } from "../../ui/Unavailable";
import { SessionTranscript } from "../agent/SessionTranscript";

export type DockTab = "agent" | "reference" | "annotations" | "review" | "claim";
const TABS: readonly TabSpec<DockTab>[] = [
  { id: "agent", label: "Agent", icon: "sparkle" },
  { id: "reference", label: "Reference", icon: "book-open" },
  { id: "annotations", label: "Annotations", icon: "sticky-note" },
  { id: "review", label: "Review", icon: "comment" },
  { id: "claim", label: "Claim", icon: "target" },
];
const WHY: Record<"agent" | "review", string> = {
  agent:
    "No agent session about this PDF yet. Select a passage, right-click it and choose Ask the agent, then Explain.",
  review: "Comments and review threads on a PDF have no server method (ADR-0056).",
};
const CLAIM_WHY =
  "Claims, their checks and the evidence from this document are not built (ADR-0033).";

/**
 * The Claim panel of reader.html: the claim's header, its statement and scope, its four checks and its
 * evidence. Claims are not built, so each part is drawn and says so; none shows a claim that does not exist.
 */
function ClaimPanel() {
  return (
    <>
      <div className="dock-head">
        <span className="grow" />
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="Claim options"
          {...unavailable("Claim options")}
        >
          <Icon name="more" />
        </button>
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region */}
      <div className="dock-scroll" tabIndex={0}>
        <section aria-label="Statement and scope">
          <Unavailable title="Claim">{CLAIM_WHY}</Unavailable>
        </section>
        <section aria-labelledby="checks-h">
          <div className="dock-sec-head">
            <h3 id="checks-h">Checks</h3>
            <span className="meta">four dimensions, none rolled up</span>
          </div>
          <Unavailable title="Checks">
            Locator, semantic support, execution and method need a claim.
          </Unavailable>
        </section>
        <section aria-labelledby="ev-h">
          <div className="dock-sec-head">
            <h3 id="ev-h">Evidence</h3>
          </div>
          <Unavailable title="Evidence">
            A passage cannot be used as evidence until claims are built.
          </Unavailable>
        </section>
      </div>
    </>
  );
}

/**
 * The reader's dock (reader.html): Agent, Reference, Review and Claim, in the Library dock's order. Reference holds
 * what the reader's own side panel held; the others are drawn and honest about what is missing.
 */
export function ReaderDock({
  reference,
  annotations,
  tab,
  onTab,
  sessionId,
}: {
  reference: ReactNode;
  /** The PDF's outline and the notes made on it. */
  annotations: ReactNode;
  tab: DockTab;
  onTab(tab: DockTab): void;
  /** The agent session started from this PDF, when there is one. */
  sessionId: string | undefined;
}) {
  const setTab = onTab;
  const label = TABS.find((entry) => entry.id === tab)?.label ?? "";
  return (
    <aside className="dock" aria-label="Dock">
      <Tabs<DockTab>
        prefix="dock"
        label="Dock panels"
        tabs={TABS}
        selected={tab}
        onSelect={setTab}
      />
      <div
        className="dock-body"
        role="tabpanel"
        id={`panel-dock-${tab}`}
        aria-labelledby={`tab-dock-${tab}`}
        aria-label={label}
      >
        {tab === "reference" ? (
          reference
        ) : tab === "annotations" ? (
          annotations
        ) : tab === "agent" && sessionId !== undefined ? (
          <SessionTranscript sessionId={sessionId}>{null}</SessionTranscript>
        ) : tab === "claim" ? (
          <ClaimPanel />
        ) : (
          <Unavailable title={label}>{WHY[tab]}</Unavailable>
        )}
      </div>
    </aside>
  );
}
