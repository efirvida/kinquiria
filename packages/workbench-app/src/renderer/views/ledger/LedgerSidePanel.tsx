// biome-ignore-all lint/a11y: the mockup draws the saved views as a tree of rows and its filters as labelled checkboxes; the parity gate pins that markup

import { DIMENSIONS, OUTCOME_DOT, OUTCOME_WORDS, type Outcome } from "../../ui/ClaimChip";
import { Icon } from "../../ui/Icon";
import { unavailable, unavailableBecause } from "../../ui/Unavailable";
import {
  type ClaimRow,
  type Claims,
  type Filters,
  scopes,
  UNBUILT_VIEWS,
  VIEWS,
  viewCount,
} from "./ledger-model";

const STATES: readonly Outcome[] = ["pass", "inconclusive", "fail", "not_run"];

/** One checkbox row of the Kind and Review lists: an icon, a label and how many. */
function Check({
  icon,
  label,
  count,
  checked,
  onChange,
  why,
}: {
  icon: "target" | "file-text" | "play" | "image" | "flag" | "user";
  label: string;
  count: number;
  checked: boolean;
  onChange?: (checked: boolean) => void;
  /** Why the box cannot be changed, when it cannot. */
  why?: string;
}) {
  return (
    <li>
      <label>
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange?.(event.target.checked)}
          {...(why === undefined ? {} : unavailable(why))}
        />
        <Icon name={icon} />
        <span className="label">{label}</span>
        <span className="badge-count">{count}</span>
      </label>
    </li>
  );
}

/** The Ledger's side panel (ledger.html): kinds, check states per dimension, scope, review filters and saved views. */
export function LedgerSidePanel({
  data,
  filters,
  onFilters,
}: {
  data: Claims | undefined;
  filters: Filters;
  onFilters(next: Filters): void;
}) {
  const counts = data?.counts;
  const rows: readonly ClaimRow[] = data?.claims ?? [];
  const dimension = DIMENSIONS.find(({ id }) => id === filters.dimension) ?? DIMENSIONS[1];
  const set = (patch: Partial<Filters>) => onFilters({ ...filters, ...patch });
  const other = (kind: string) => counts?.byKind[kind] ?? 0;
  return (
    <aside className="sidepanel" aria-label="Ledger side panel">
      <div className="panel-head">
        <h2 className="panel-title">Ledger</h2>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="Save current filters as a view"
          {...unavailable("Save current filters as a view")}
          title={unavailableBecause("saved views are not stored yet")}
        >
          <Icon name="bookmark" />
        </button>
      </div>
      <div className="panel-body">
        <div className="panel-section">
          <div className="section-label">Kind</div>
          <ul className="lg-checks" aria-label="Kind of record">
            <Check
              icon="target"
              label="Claims"
              count={counts?.claims ?? 0}
              checked={filters.claims}
              onChange={(claims) => set({ claims })}
            />
            <Check
              icon="file-text"
              label="Sources"
              count={other("source")}
              checked={false}
              why="Listing sources"
            />
            <Check
              icon="play"
              label="Runs"
              count={other("run")}
              checked={false}
              why="Listing runs"
            />
            <Check
              icon="image"
              label="Artifacts"
              count={other("artifact")}
              checked={false}
              why="Listing artifacts"
            />
          </ul>
        </div>

        <div className="panel-section">
          <div className="section-label">Check state</div>
          <div className="lg-filter">
            <label className="sr-only" htmlFor="dim">
              Check dimension
            </label>
            <select
              className="select"
              id="dim"
              value={filters.dimension}
              onChange={(event) =>
                set({ dimension: event.target.value as Filters["dimension"], states: [] })
              }
            >
              {DIMENSIONS.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            <div className="lg-states" role="group" aria-label={`${dimension.name} state`}>
              {STATES.map((state) => (
                <button
                  key={state}
                  className="chip"
                  type="button"
                  aria-pressed={filters.states.includes(state)}
                  onClick={() =>
                    set({
                      states: filters.states.includes(state)
                        ? filters.states.filter((kept) => kept !== state)
                        : [...filters.states, state],
                    })
                  }
                >
                  <span className={`dot ${OUTCOME_DOT[state]}`} />
                  {OUTCOME_WORDS[state]}{" "}
                  <span className="tnum">{counts?.byDimension[dimension.id][state] ?? 0}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="panel-section">
          <div className="section-label">Scope</div>
          <div className="lg-filter">
            <label className="sr-only" htmlFor="scope">
              Scope
            </label>
            <select
              className="select"
              id="scope"
              value={filters.scope ?? ""}
              onChange={(event) =>
                set({ scope: event.target.value === "" ? undefined : event.target.value })
              }
            >
              <option value="">Any scope</option>
              {scopes(rows).map(({ scope, count }) => (
                <option key={scope} value={scope}>
                  {scope} · {count}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="panel-section">
          <div className="section-label">Review</div>
          <ul className="lg-checks" aria-label="Review filters">
            <Check
              icon="flag"
              label="Has open findings"
              count={counts?.withOpenFindings ?? 0}
              checked={filters.openFindings}
              onChange={(openFindings) => set({ openFindings })}
            />
            <Check
              icon="user"
              label="Needs a person to promote"
              count={counts?.byStatus.draft ?? 0}
              checked={filters.needsPerson}
              onChange={(needsPerson) => set({ needsPerson })}
            />
          </ul>
        </div>

        <div className="panel-section">
          <div className="section-label">Saved views</div>
          <ul role="tree" className="tree" aria-label="Saved views">
            {VIEWS.map((view) => (
              <li
                key={view.id}
                role="treeitem"
                className="tree-row"
                aria-selected={filters.view === view.id}
                tabIndex={0}
                onClick={() => set({ view: view.id })}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    set({ view: view.id });
                  }
                }}
              >
                <Icon name={view.icon} />
                <span className="label">{view.label}</span>
                <span className="trail">
                  <span className="badge-count">
                    {counts === undefined ? 0 : viewCount(counts, view.id)}
                  </span>
                </span>
              </li>
            ))}
            {UNBUILT_VIEWS.map((view) => (
              <li
                key={view.label}
                role="treeitem"
                className="tree-row"
                aria-selected="false"
                aria-disabled="true"
                title={unavailableBecause(view.reason)}
              >
                <Icon name="bookmark" />
                <span className="label">{view.label}</span>
                <span className="trail">
                  <span className="badge-count">–</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </aside>
  );
}
