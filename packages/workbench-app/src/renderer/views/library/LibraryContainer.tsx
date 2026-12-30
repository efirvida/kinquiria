import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF, onImportLink } from "../../route";
import { Failure } from "../../ui/Failure";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { type Modifiers, pick } from "../../ui/selection";
import { LibraryFilters, useChosen } from "./LibraryFilters";
import { LibraryTable, type RowActions, useColumnLabels } from "./LibraryTable";
import {
  COLUMNS,
  type Column,
  DEFAULT_SORT,
  filterCount,
  filterParams,
  NO_FILTERS,
  nextSort,
  type ReferenceFilters,
  readColumns,
  type SortKey,
  storeColumns,
} from "./reference-filters";
import { type Location, nameOf, type SourceRow } from "./types";
import type { Program } from "./useBibImport";
import type { ManyActions } from "./useManyReferences";
import { allSourceRows, useSourceRows } from "./useSourceRows";

const ORDERS: readonly SortKey[] = ["title", "author", "year", "citedBy", "added"];

/** The References page: the search, the filters, the "…" menu and the table (library.html). */
export function LibraryContainer({
  path,
  libraryId,
  workKind,
  selected,
  picked,
  filters,
  onFilters: setFilters,
  actions,
  many,
  onSelect,
  onComplete,
  onRetractions,
  onAddReference,
  onImportBib,
  onImportFrom,
}: {
  path: readonly Location[];
  libraryId: string | null;
  workKind?: string | undefined;
  selected: string | undefined;
  /** The references selected, when they are several. */
  picked: readonly SourceRow[];
  filters: ReferenceFilters;
  onFilters(filters: ReferenceFilters): void;
  actions: RowActions;
  many: ManyActions;
  /** `rows`: all the ones selected. */
  onSelect(ref: string, rows: readonly SourceRow[]): void;
  onComplete(): void;
  onRetractions(): void;
  onAddReference(): void;
  onImportBib(): void;
  onImportFrom(program: Program): void;
}) {
  const { t, i18n } = useLingui();
  const labels = useColumnLabels();
  const [text, setText] = useState("");
  const [sort, setSort] = useState(DEFAULT_SORT);
  const [columns, setColumns] = useState<readonly Column[]>(readColumns);
  const search = useRef<HTMLInputElement>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const deferred = useDeferredValue(text).trim();
  const inProject = useChosen();
  const chosen = path.find((location) => location.id === libraryId);
  const scope = {
    ...(libraryId === null ? {} : { libraryId }),
    ...(workKind === undefined ? {} : { workKind }),
  };
  const params = {
    ...scope,
    ...(deferred === "" ? {} : { filter: deferred }),
    ...filterParams(filters, inProject),
    ...(columns.includes("claims") ? { includeClaims: true } : {}),
    sort,
  };
  const rows = useSourceRows(params);
  const bridge = useBridge();
  // Shift takes all from here.
  const [anchor, setAnchor] = useState<string>();
  const chosenRefs = useMemo(
    () =>
      new Set(
        picked.length > 1
          ? picked.map(({ qualifiedRef }) => qualifiedRef)
          : selected === undefined
            ? []
            : [selected],
      ),
    [picked, selected],
  );
  const select = (ref: string, modifiers: Modifiers = {}) => {
    const byRef = new Map([...picked, ...rows.rows].map((row) => [row.qualifiedRef, row]));
    // The rows of the table come first, in its order; the ones taken with Ctrl+A and not read yet are after them.
    const order = [
      ...new Set([...rows.rows.map(({ qualifiedRef }) => qualifiedRef), ...chosenRefs]),
    ];
    const next = pick(
      {
        selected: [...chosenRefs],
        ...(selected === undefined ? {} : { primary: selected, anchor: anchor ?? selected }),
      },
      order,
      ref,
      modifiers,
    );
    // Something stays selected: the last one cannot be taken out.
    if (next.primary === undefined) return;
    setAnchor(next.anchor);
    onSelect(
      next.primary,
      next.selected.flatMap((one) => byRef.get(one) ?? []),
    );
  };
  const selectAll = async () => {
    const every = await allSourceRows(bridge, params);
    const [first] = every;
    if (first !== undefined) onSelect(selected ?? first.qualifiedRef, every);
  };
  // Another list: what was selected in the one before is not on screen.
  const asked = JSON.stringify({ ...params, sort: undefined });
  const list = useRef(asked);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when what is asked changes
  useEffect(() => {
    if (list.current === asked) return;
    list.current = asked;
    if (picked.length > 1 && selected !== undefined) onSelect(selected, []);
  }, [asked]);
  // Everything in the scope, for "8 of 1,296" and to tell an empty library from one where nothing matches.
  const whole = useRequest("library.sources", { ...scope, limit: 1 });
  useEvent("library.changed", whole.reload);
  const empty = whole.data?.total === 0 && workKind === undefined;
  const inbox = useRequest("imports.list", empty ? {} : null);
  useEvent("library.changed", inbox.reload);
  const waiting = inbox.data?.documents.filter(({ state }) => state === "waiting").length ?? 0;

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

  if (empty)
    return (
      <div className="lb-empty" id="lib-empty">
        <h1>
          <Trans>This library is empty</Trans>
        </h1>
        <p>
          {waiting === 0 ? (
            <Trans>
              Add the works you read and cite. What you import waits in Documents to review until
              you put it in a library.
            </Trans>
          ) : (
            t`${plural(waiting, { one: "# document waits in Documents to review. Put it in a library to search and cite it.", other: "# documents wait in Documents to review. Put them in a library to search and cite them." })}`
          )}
        </p>
        <div className="lb-empty-acts">
          {waiting > 0 && (
            <a className="btn btn-primary" id="empty-review" href={HREF.imports}>
              <Icon name="inbox" />
              <Trans>Review documents</Trans>
            </a>
          )}
          <button
            className={waiting === 0 ? "btn btn-primary" : "btn"}
            type="button"
            id="empty-add"
            onClick={onAddReference}
          >
            <Icon name="plus" />
            <Trans>Add a reference…</Trans>
          </button>
          <button className="btn" type="button" id="empty-bib" onClick={onImportBib}>
            <Icon name="upload" />
            <Trans>Import references (.bib, .ris)…</Trans>
          </button>
          <button
            className="btn"
            type="button"
            id="empty-zotero"
            onClick={() => onImportFrom("zotero")}
          >
            <Icon name="book-open" />
            <Trans>Import from Zotero…</Trans>
          </button>
          <button
            className="btn"
            type="button"
            id="empty-endnote"
            onClick={() => onImportFrom("endnote")}
          >
            <Icon name="book-open" />
            <Trans>Import from EndNote…</Trans>
          </button>
          <a className="btn" href={HREF.import} onClick={onImportLink}>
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
          chosen={inProject}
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
          commands={t`Library`}
          className="btn btn-sm btn-ghost btn-icon"
          id="lib-more"
          label={t`More`}
          rows={() => [
            {
              label: all ? t`Complete your libraries…` : t`Complete this library…`,
              icon: "download",
              run: onComplete,
            },
            {
              label: t`Check for retractions…`,
              icon: "alert",
              run: onRetractions,
            },
            {
              label: t`Export this list`,
              icon: "download",
              sub: many.exportRows(async () =>
                (await allSourceRows(bridge, params)).map(({ qualifiedRef }) => qualifiedRef),
              ),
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
        picked={chosenRefs}
        columns={columns}
        sort={sort}
        actions={actions}
        many={many}
        busy={rows.stale}
        onSort={setSort}
        onSelect={select}
        onSelectAll={() => void selectAll()}
        onMore={rows.total !== undefined && rows.rows.length < rows.total ? rows.more : undefined}
      >
        {rows.error !== undefined && <Failure>{rows.error}</Failure>}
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
