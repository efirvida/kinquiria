import { Plural, useLingui } from "@lingui/react/macro";
import { DIMENSIONS, OUTCOME_NAME, OUTCOMES } from "../../ui/claim-words";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { FilterPanel } from "../library/FilterPanel";
import { type Filters, filterCount, type SortId } from "./ledger-model";

/** The columns the person can add to the list. */
export interface Columns {
  readonly last: boolean;
  readonly version: boolean;
}

/** Over the list: find, filter, how many are left, and the order and the columns. */
export function ClaimsToolbar({
  filters,
  scopes,
  sort,
  columns,
  count,
  records,
  onFilters,
  onClear,
  onSort,
  onColumns,
  onSave,
}: {
  filters: Filters;
  scopes: readonly string[];
  sort: SortId;
  columns: Columns;
  count: number;
  /** The list is of records, not of claims. */
  records: boolean;
  onFilters(filters: Filters): void;
  onClear(): void;
  onSort(sort: SortId): void;
  onColumns(columns: Columns): void;
  onSave(): void;
}) {
  const { t, i18n } = useLingui();
  const set = (change: Partial<Filters>) => onFilters({ ...filters, ...change });
  const active = filterCount(filters);
  const order = (id: SortId, label: string) => ({
    label,
    radio: "end" as const,
    checked: sort === id,
    run: () => onSort(id),
  });
  return (
    <div className="toolbar" role="toolbar" aria-label={t`Claims filters`}>
      <div className="field">
        <Icon name="search" />
        <input
          className="input"
          type="search"
          placeholder={t`Filter claims`}
          aria-label={t`Filter claims`}
          value={filters.text}
          onChange={(event) => set({ text: event.target.value })}
        />
      </div>
      <FilterPanel
        id="filters"
        icon="filter"
        text={active === 0 ? t`Filters` : t`Filters · ${active}`}
        label={t`Filters`}
        panelClass="lg-pop"
      >
        <label className="field-label" htmlFor="dim">
          {t`Check`}
        </label>
        <select
          className="select"
          id="dim"
          value={filters.dimension ?? ""}
          onChange={(event) =>
            set({ dimension: DIMENSIONS.find(({ id }) => id === event.target.value)?.id })
          }
        >
          <option value="">{t`Any`}</option>
          {DIMENSIONS.map(({ id, name }) => (
            <option key={id} value={id}>
              {i18n._(name)}
            </option>
          ))}
        </select>
        <label className="field-label" htmlFor="out">
          {t`Outcome`}
        </label>
        <select
          className="select"
          id="out"
          value={filters.outcome ?? ""}
          onChange={(event) => set({ outcome: OUTCOMES.find((id) => id === event.target.value) })}
        >
          <option value="">{t`Any`}</option>
          {OUTCOMES.map((id) => (
            <option key={id} value={id}>
              {i18n._(OUTCOME_NAME[id])}
            </option>
          ))}
        </select>
        <label className="field-label" htmlFor="scope">
          {t`Applies to`}
        </label>
        <select
          className="select"
          id="scope"
          value={filters.scope ?? ""}
          onChange={(event) => set({ scope: event.target.value || undefined })}
        >
          <option value="">{t`Anything`}</option>
          {scopes.map((scope) => (
            <option key={scope} value={scope}>
              {scope}
            </option>
          ))}
        </select>
        <label className="lg-tick">
          <input
            type="checkbox"
            checked={filters.against}
            onChange={(event) => set({ against: event.target.checked })}
          />{" "}
          {t`Has evidence against it`}
        </label>
        <label className="lg-tick">
          <input
            type="checkbox"
            checked={filters.retracted}
            onChange={(event) => set({ retracted: event.target.checked })}
          />{" "}
          {t`Rests on a retracted source`}
        </label>
        <button className="btn btn-sm btn-ghost" type="button" onClick={onClear}>
          {t`Clear filters`}
        </button>
      </FilterPanel>
      <span className="grow" />
      <span className="meta tnum" role="status">
        {records ? t`${count} shown` : <Plural value={count} one="# claim" other="# claims" />}
      </span>
      <MenuButton
        commands={t`Claims`}
        label={t`More`}
        className="btn btn-sm btn-ghost btn-icon"
        rows={[
          order("id", t`Sort by number`),
          order("last", t`Sort by last check`),
          order("against", t`Sort by evidence against`),
          "-",
          {
            label: t`Last check`,
            checked: columns.last,
            stays: true,
            run: () => onColumns({ ...columns, last: !columns.last }),
          },
          {
            label: t`Version`,
            checked: columns.version,
            stays: true,
            run: () => onColumns({ ...columns, version: !columns.version }),
          },
          "-",
          { label: t`Save this view…`, icon: "bookmark", run: onSave },
        ]}
      />
    </div>
  );
}
