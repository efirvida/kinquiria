import { Trans, useLingui } from "@lingui/react/macro";
import { useDeferredValue, useRef, useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { LibraryFilters, useChosenKeywords } from "./LibraryFilters";
import { LibraryTable, type RowActions, useColumnLabels } from "./LibraryTable";
import {
  COLUMNS,
  type Column,
  DEFAULT_SORT,
  filterCount,
  filterParams,
  NO_FILTERS,
  nextSort,
  readColumns,
  type SortKey,
  storeColumns,
} from "./reference-filters";
import { type Location, nameOf } from "./types";
import { useSourceRows } from "./useSourceRows";

const ORDERS: readonly SortKey[] = ["title", "author", "year", "citedBy", "added"];

/** The References page: the search, the filters, the "…" menu and the table (library.html). */
export function LibraryContainer({
  path,
  libraryId,
  workKind,
  selected,
  actions,
  onSelect,
  onComplete,
  onAddReference,
  onImportBib,
}: {
  path: readonly Location[];
  libraryId: string | null;
  workKind?: string | undefined;
  selected: string | undefined;
  actions: RowActions;
  onSelect(ref: string): void;
  onComplete(): void;
  onAddReference(): void;
  onImportBib(): void;
}) {
  const { t, i18n } = useLingui();
  const labels = useColumnLabels();
  const [text, setText] = useState("");
  const [filters, setFilters] = useState(NO_FILTERS);
  const [sort, setSort] = useState(DEFAULT_SORT);
  const [columns, setColumns] = useState<readonly Column[]>(readColumns);
  const search = useRef<HTMLInputElement>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const deferred = useDeferredValue(text).trim();
  const chosenKeywords = useChosenKeywords();
  const chosen = path.find((location) => location.id === libraryId);
  const scope = {
    ...(libraryId === null ? {} : { libraryId }),
    ...(workKind === undefined ? {} : { workKind }),
  };
  const rows = useSourceRows({
    ...scope,
    ...(deferred === "" ? {} : { filter: deferred }),
    ...filterParams(filters, chosenKeywords),
    ...(columns.includes("claims") ? { includeClaims: true } : {}),
    sort,
  });
  // Everything in the scope, for "8 of 1,296" and to tell an empty library from one where nothing matches.
  const whole = useRequest("library.sources", { ...scope, limit: 1 });
  useEvent("library.changed", whole.reload);

  const all = libraryId === null;
  const title = chosen === undefined ? t`All libraries` : nameOf(chosen);
  const searchLabel = all ? t`Search your references` : t`Search this library`;
  const setColumn = (column: Column) => {
    const next = columns.includes(column)
      ? columns.filter((id) => id !== column)
      : [...columns, column];
    setColumns(next);
    storeColumns(next);
  };
  const narrowed = deferred !== "" || filterCount(filters) > 0;

  if (whole.data?.total === 0 && workKind === undefined)
    return (
      <div className="lb-empty" id="lib-empty">
        <h1>
          <Trans>This library is empty</Trans>
        </h1>
        <p>
          <Trans>
            Add the works you read and cite. What you import waits in Documents to review until you
            put it in a library.
          </Trans>
        </p>
        <div className="lb-empty-acts">
          <button className="btn btn-primary" type="button" id="empty-add" onClick={onAddReference}>
            <Icon name="plus" />
            <Trans>Add a reference…</Trans>
          </button>
          <button className="btn" type="button" id="empty-bib" onClick={onImportBib}>
            <Icon name="upload" />
            <Trans>Import a .bib file…</Trans>
          </button>
          <a className="btn" href={HREF.import}>
            <Icon name="folder-open" />
            <Trans>Import a folder of PDFs…</Trans>
          </a>
          <a className="btn btn-ghost" href={HREF.discover}>
            <Icon name="compass" />
            <Trans>Search literature</Trans>
          </a>
        </div>
      </div>
    );

  return (
    <>
      <div className="toolbar" role="toolbar" aria-label={t`Library filters`}>
        <div className="field">
          <Icon name="search" />
          <input
            ref={search}
            className="input"
            type="search"
            placeholder={searchLabel}
            aria-label={searchLabel}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <LibraryFilters
          libraries={chosen === undefined ? path : [chosen]}
          value={filters}
          chosenKeywords={chosenKeywords}
          onChange={setFilters}
          slot={slot}
        />
        <span className="grow" />
        <span className="meta tnum">
          {rows.total !== undefined &&
            whole.data !== undefined &&
            t`${i18n.number(rows.total)} of ${i18n.number(whole.data.total)}`}
        </span>
        <MenuButton
          className="btn btn-sm btn-ghost btn-icon"
          id="lib-more"
          label={t`More`}
          rows={() => [
            {
              label: all ? t`Complete your libraries…` : t`Complete this library…`,
              icon: "download",
              run: onComplete,
            },
            "-",
            {
              label: t`Order by`,
              icon: "sort",
              sub: ORDERS.map((by) => {
                const name = by === "added" ? t`Date added` : labels[by];
                return {
                  label: by !== sort.by ? name : `${name} ${sort.order === "desc" ? "↓" : "↑"}`,
                  run: () => setSort(nextSort(sort, by)),
                };
              }),
            },
            {
              label: t`Columns`,
              icon: "columns",
              sub: COLUMNS.filter(({ id }) => id !== "added").map(({ id }) => ({
                label: labels[id],
                checked: columns.includes(id),
                stays: true,
                run: () => setColumn(id),
              })),
            },
          ]}
        />
      </div>
      <div className="lb-slot" ref={setSlot} />
      <LibraryTable
        title={title}
        rows={rows.rows}
        selected={selected}
        columns={columns}
        sort={sort}
        actions={actions}
        busy={rows.stale}
        onSort={setSort}
        onSelect={onSelect}
        onMore={rows.total !== undefined && rows.rows.length < rows.total ? rows.more : undefined}
      >
        {rows.error !== undefined && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {rows.error}
          </p>
        )}
        {rows.total === 0 && rows.error === undefined && (
          <div className="lb-none" id="lib-none">
            <p>
              <Trans>No reference matches your search and filters.</Trans>
            </p>
            {narrowed && (
              <button
                className="btn btn-sm"
                type="button"
                id="lib-none-clear"
                onClick={() => {
                  setText("");
                  setFilters(NO_FILTERS);
                  search.current?.focus();
                }}
              >
                <Trans>Clear them</Trans>
              </button>
            )}
          </div>
        )}
      </LibraryTable>
    </>
  );
}
