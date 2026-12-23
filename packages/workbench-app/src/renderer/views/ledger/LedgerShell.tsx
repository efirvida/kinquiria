import { useEffect, useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { useDockDefault } from "../../ui/panels";
import type { StatusItem } from "../../ui/StatusBar";
import { panelId, type TabSpec, Tabs } from "../../ui/Tabs";
import { Unavailable } from "../../ui/Unavailable";
import { ClaimPanel } from "./ClaimPanel";
import { ClaimsTable } from "./ClaimsTable";
import { LedgerSidePanel } from "./LedgerSidePanel";
import { LedgerSummary } from "./LedgerSummary";
import {
  type Filters,
  filtered,
  NO_FILTERS,
  PAGE_SIZE,
  SORTS,
  type SortId,
  sorted,
} from "./ledger-model";

type MainTab = "ledger" | "drafts";
type DockTab = "agent" | "review" | "claim";

const MAIN_TABS: readonly TabSpec<MainTab>[] = [
  { id: "ledger", label: "Ledger", icon: "list-checks", closeLabel: "Close Ledger" },
  { id: "drafts", label: "Drafts to promote", icon: "bookmark" },
];
const DOCK_TABS: readonly TabSpec<DockTab>[] = [
  { id: "agent", label: "Agent", icon: "sparkle" },
  { id: "review", label: "Review", icon: "comment" },
  { id: "claim", label: "Claim", icon: "target" },
];

/**
 * The Ledger page (ledger.html): the claims of the project's ledgers with one state per check dimension and never one
 * score (ADR-0001), their filters, and the chosen claim in the dock. It reads and never writes (ADR-0056 decision 9).
 */
export function LedgerShell({ onStatus }: { onStatus(items: readonly StatusItem[]): void }) {
  // ledger.html draws its dock 380 px wide.
  useDockDefault(380);
  const claims = useRequest("ledger.claims", {});
  useEvent("ledger.changed", claims.reload);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [sort, setSort] = useState<SortId>("id");
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<string>();
  const [dock, setDock] = useState<DockTab>("claim");
  const { data, error } = claims;

  useEffect(() => {
    onStatus(
      data === undefined
        ? []
        : [
            {
              icon: "list-checks",
              text: `${data.counts.claims} claims · ${data.counts.byStatus.draft} drafts`,
              title: "Claims in this project",
            },
            {
              icon: "flag",
              text: `${data.counts.openFindings} open ${data.counts.openFindings === 1 ? "finding" : "findings"}`,
              title: "Findings that no newer revision has addressed",
            },
          ],
    );
  }, [data, onStatus]);

  const rows = sorted(filtered(data?.claims ?? [], filters), sort);
  // A reload or a filter can leave fewer pages than the one shown.
  const shownPage = Math.min(page, Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1));
  const selected = data?.claims.some((row) => row.id === picked) ? picked : rows[0]?.id;
  const filter = (next: Filters) => {
    setFilters(next);
    setPage(0);
  };
  const tab: MainTab = filters.view === "drafts" ? "drafts" : "ledger";
  const nextSort = () => {
    const at = SORTS.findIndex(({ id }) => id === sort);
    setSort(SORTS[(at + 1) % SORTS.length]?.id ?? "id");
    setPage(0);
  };

  return (
    <>
      <LedgerSidePanel data={data} filters={filters} onFilters={filter} />
      <main className="main" aria-label="Ledger">
        <Tabs<MainTab>
          prefix="ledger"
          label="Open views"
          tabs={MAIN_TABS}
          selected={tab}
          onSelect={(id) => filter({ ...filters, view: id === "drafts" ? "drafts" : "all" })}
        />
        <div id={panelId("ledger", tab)} className="lg-panel">
          {data !== undefined && <LedgerSummary counts={data.counts} />}
          <div className="toolbar" role="toolbar" aria-label="Ledger filters">
            <div className="field">
              <Icon name="search" />
              <input
                className="input"
                type="search"
                placeholder="Filter claims"
                aria-label="Filter claims"
                value={filters.text}
                onChange={(event) => filter({ ...filters, text: event.target.value })}
              />
            </div>
            {filters.claims && (
              <button
                className="chip chip-selected"
                type="button"
                aria-label="Kind: claims, remove this filter"
                onClick={() => filter({ ...filters, claims: false })}
              >
                <Icon name="filter" />
                Kind: claims <Icon name="x" />
              </button>
            )}
            <span className="grow" />
            <span className="meta tnum">
              {rows.length} {rows.length === 1 ? "claim" : "claims"}
            </span>
            <button className="btn btn-sm btn-ghost" type="button" onClick={nextSort}>
              <Icon name="sort" />
              Sort: {SORTS.find(({ id }) => id === sort)?.label}
            </button>
          </div>
          {error !== undefined ? (
            <p className="notice is-error" role="alert">
              <Icon name="alert" />
              {error}
            </p>
          ) : data === undefined ? (
            <p className="empty">Loading…</p>
          ) : (
            <>
              {data.truncated && (
                <p className="notice">
                  <Icon name="info" />
                  Only the first {data.claims.length} claims are listed.
                </p>
              )}
              <ClaimsTable
                rows={rows}
                page={shownPage}
                selected={selected}
                onSelect={(id) => {
                  setPicked(id);
                  setDock("claim");
                }}
                onPage={setPage}
              />
            </>
          )}
        </div>
      </main>
      <aside className="dock" aria-label="Dock">
        <Tabs<DockTab>
          prefix="dock"
          label="Dock panels"
          tabs={DOCK_TABS}
          selected={dock}
          onSelect={setDock}
        />
        {dock === "claim" ? (
          <ClaimPanel id={selected} onReview={() => setDock("review")} />
        ) : (
          <div
            className="dock-body"
            role="tabpanel"
            id={`panel-dock-${dock}`}
            aria-labelledby={`tab-dock-${dock}`}
          >
            {dock === "review" ? (
              <Unavailable title="Review">
                Answering a finding has no server method. The Claim tab shows every finding and
                where it stands.
              </Unavailable>
            ) : (
              <Unavailable title="Agent">
                The agent cannot be asked about a claim from here. Ask it in the Agent view.
              </Unavailable>
            )}
          </div>
        )}
      </aside>
    </>
  );
}
