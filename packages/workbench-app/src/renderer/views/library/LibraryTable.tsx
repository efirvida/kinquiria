import { useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { readerHref } from "../../pdf/target";
import { isoDay } from "../../ui/day";
import { Menu, type MenuRow } from "../../ui/Menu";
import { RetractionMark } from "../../ui/RetractionMark";
import { rowTo } from "../../ui/roving";
import { StatusLabel } from "../../ui/StatusLabel";
import type { Modifiers } from "../../ui/selection";
import { useEndInSight } from "../../ui/useEndInSight";
import { ReferenceModal } from "./ReferenceModal";
import {
  COLUMNS,
  type Column,
  nextSort,
  type Sort,
  type SortKey,
  tableWidth,
} from "./reference-filters";
import { TypedChip } from "./TypedChip";
import type { Searchable, SourceRow } from "./types";
import type { ManyActions } from "./useManyReferences";

const SEARCHABLE_LOOK: Record<Searchable, { tone: "on" | "off"; icon: "file-text" | "file" }> = {
  full_text: { tone: "on", icon: "file-text" },
  abstract_only: { tone: "off", icon: "file" },
  not_indexed: { tone: "off", icon: "file" },
};

/** What a person can do with the reference that is selected; the same rows and keys everywhere it is shown. */
export interface RowActions {
  items(ref: string): readonly MenuRow[];
  edit(ref: string): void;
  remove(ref: string): void;
  /** Copies its citation as text. */
  cite(ref: string): void;
}

/** The titles of the columns, as the table and the Columns and Order menus call them. */
export function useColumnLabels(): Record<SortKey, string> {
  const { t } = useLingui();
  return {
    title: t`Title`,
    author: t`Author`,
    year: t`Year`,
    venue: t`Venue`,
    text: t`Text`,
    library: t`Library`,
    citedBy: t`Cited by`,
    claims: t`Claims`,
    files: t`Files`,
    added: t`Added`,
  };
}

const modifiersOf = (event: {
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
}): Modifiers => ({ toggle: event.ctrlKey || event.metaKey, range: event.shiftKey });

/** The references table of library.html: a grid ordered by a click on a column, with the title the widest one. */
export function LibraryTable({
  title,
  rows,
  selected,
  picked,
  columns,
  sort,
  actions,
  many,
  busy,
  onSort,
  onSelect,
  onSelectAll,
  onMore,
  children,
}: {
  title: string;
  rows: readonly SourceRow[];
  /** The one the dock shows, and where the keys are. */
  selected: string | undefined;
  /** Every reference selected; more than one when the person took several. */
  picked: ReadonlySet<string>;
  columns: readonly Column[];
  sort: Sort;
  actions: RowActions;
  many: ManyActions;
  /** The rows answer the previous question; the new ones are being read. */
  busy: boolean;
  onSort(sort: Sort): void;
  onSelect(ref: string, modifiers?: Modifiers): void;
  onSelectAll(): void;
  /** Read the next rows; absent when every row is here. */
  onMore: (() => void) | undefined;
  /** Under the rows: nothing matches, or the list could not be read. */
  children?: ReactNode;
}) {
  const { t, i18n } = useLingui();
  const labels = useColumnLabels();
  const scroller = useRef<HTMLElement>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  const [menu, setMenu] = useState<{ ref: string; x: number; y: number }>();
  // The reference opened without a PDF to read: its details, larger.
  const [details, setDetails] = useState<string>();
  const shown = COLUMNS.filter(({ id }) => columns.includes(id));
  const roving = rows.some((row) => row.qualifiedRef === selected)
    ? selected
    : rows[0]?.qualifiedRef;

  const end = useEndInSight(scroller, rows.length, onMore);

  const hasPdf = (row: SourceRow) => row.attachments.some((file) => file.kind === "pdf");
  const open = (row: SourceRow) => {
    if (hasPdf(row)) window.location.hash = readerHref({ ref: row.qualifiedRef });
    else setDetails(row.qualifiedRef);
  };
  /** What is done most with a reference comes first: reading it. */
  const rowsOf = (ref: string): readonly MenuRow[] => {
    const row = rows.find(({ qualifiedRef }) => qualifiedRef === ref);
    return [
      ...(row !== undefined && hasPdf(row)
        ? [{ label: t`Open PDF`, icon: "book-open", run: () => open(row) } as const]
        : []),
      ...actions.items(ref),
    ];
  };
  const rowOf = (ref: string) =>
    body.current?.querySelector<HTMLElement>(`[data-ref="${CSS.escape(ref)}"]`);

  /** The row is one of several selected: what is asked of it is asked of all. */
  const several = (ref: string) => picked.size > 1 && picked.has(ref);

  const onKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, row: SourceRow) => {
    const to = rowTo(event.key, rows.indexOf(row), rows.length);
    const target = to === undefined ? undefined : rows[to];
    if (target !== undefined) {
      event.preventDefault();
      onSelect(target.qualifiedRef, { range: event.shiftKey });
      rowOf(target.qualifiedRef)?.focus();
    } else if (event.key === " ") {
      event.preventDefault();
      onSelect(row.qualifiedRef, modifiersOf(event));
    } else if (event.key.toLowerCase() === "a" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      onSelectAll();
    } else if (event.key === "Enter") {
      event.preventDefault();
      onSelect(row.qualifiedRef);
      open(row);
    } else if (event.key.toLowerCase() === "e" && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      onSelect(row.qualifiedRef);
      actions.edit(row.qualifiedRef);
    } else if (event.key.toLowerCase() === "c" && (event.ctrlKey || event.metaKey)) {
      // Selected text is copied as everywhere; with none, the citation is.
      if (window.getSelection()?.toString() !== "") return;
      event.preventDefault();
      if (several(row.qualifiedRef)) many.copyCitations();
      else actions.cite(row.qualifiedRef);
    } else if (event.key === "Delete") {
      event.preventDefault();
      if (several(row.qualifiedRef)) return many.remove();
      onSelect(row.qualifiedRef);
      actions.remove(row.qualifiedRef);
    } else if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      event.preventDefault();
      const at = event.currentTarget.getBoundingClientRect();
      if (!several(row.qualifiedRef)) onSelect(row.qualifiedRef);
      setMenu({ ref: row.qualifiedRef, x: at.left + 24, y: at.bottom });
    }
  };

  const words: Record<Searchable, string> = {
    full_text: t`Full text`,
    abstract_only: t`Abstract only`,
    not_indexed: t`Not searchable yet`,
  };
  const author = (row: SourceRow) =>
    row.firstAuthor === undefined
      ? "—"
      : (row.authorCount ?? 1) > 1
        ? t`${row.firstAuthor} et al.`
        : row.firstAuthor;
  const cell = (row: SourceRow, column: Column): ReactNode => {
    switch (column) {
      case "author":
        return author(row);
      case "year":
        return row.year ?? "—";
      case "venue":
        return row.venue ?? "—";
      case "text":
        return (
          <StatusLabel {...SEARCHABLE_LOOK[row.searchable]}>{words[row.searchable]}</StatusLabel>
        );
      case "library":
        return row.libraryName;
      case "citedBy":
        return row.citedBy === undefined ? "—" : i18n.number(row.citedBy);
      case "claims":
        return row.claims ?? "—";
      case "files":
        return row.attachments.length === 0 ? "—" : row.attachments.length;
      case "added":
        return row.added === undefined ? "—" : isoDay(row.added);
    }
  };
  const heading = (by: SortKey, right?: boolean) => (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard orders the table from the "…" menu (library.html)
    <th
      key={by}
      scope="col"
      className={right === true ? "r" : undefined}
      aria-sort={sort.by === by ? (sort.order === "asc" ? "ascending" : "descending") : undefined}
      onClick={() => onSort(nextSort(sort, by))}
    >
      {labels[by]}
    </th>
  );

  return (
    <>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region */}
      <section className="table-scroll" aria-label={t`References`} tabIndex={0} ref={scroller}>
        {/* A grid: rows are selected with the arrow keys and opened with Enter. */}
        <table
          className="table"
          // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws the table as a grid whose rows are selected with the keys
          role="grid"
          aria-multiselectable="true"
          aria-label={t`References in ${title}`}
          aria-busy={busy}
          style={{ minWidth: tableWidth(columns) }}
        >
          <colgroup>
            <col />
            {shown.map(({ id, width }) => (
              <col key={id} style={{ width }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {heading("title")}
              {shown.map(({ id, r }) => heading(id, r))}
            </tr>
          </thead>
          <tbody ref={body}>
            {rows.map((row) => (
              <tr
                key={row.qualifiedRef}
                data-ref={row.qualifiedRef}
                aria-selected={picked.has(row.qualifiedRef)}
                tabIndex={row.qualifiedRef === roving ? 0 : -1}
                onMouseDown={(event) => {
                  // Taking several rows does not select their text.
                  if (event.shiftKey) event.preventDefault();
                }}
                onClick={(event) => {
                  event.currentTarget.focus();
                  onSelect(row.qualifiedRef, modifiersOf(event));
                }}
                onDoubleClick={() => open(row)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  if (!several(row.qualifiedRef)) onSelect(row.qualifiedRef);
                  setMenu({ ref: row.qualifiedRef, x: event.clientX, y: event.clientY });
                }}
                onKeyDown={(event) => onKeyDown(event, row)}
              >
                <td data-work-kind={row.workKind}>
                  <div className="cell-lead">
                    <span className="cell-title" title={row.title}>
                      {row.title}
                    </span>
                    {row.typed !== undefined && <TypedChip typed={row.typed} icon />}
                    <RetractionMark mark={row.retraction} />
                  </div>
                </td>
                {shown.map(({ id, r }) => (
                  <td
                    key={id}
                    className={r === true ? "r" : undefined}
                    title={id === "venue" ? row.venue : id === "author" ? author(row) : undefined}
                  >
                    {cell(row, id)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {children}
        {onMore !== undefined && <div ref={end} aria-hidden="true" />}
      </section>
      {menu !== undefined && (
        <Menu
          label={several(menu.ref) ? t`These references` : t`This reference`}
          at={menu}
          rows={several(menu.ref) ? many.rows() : rowsOf(menu.ref)}
          onClose={(restore) => {
            setMenu(undefined);
            if (restore) rowOf(menu.ref)?.focus();
          }}
        />
      )}
      {details !== undefined && (
        <ReferenceModal qualifiedRef={details} onClose={() => setDetails(undefined)} />
      )}
    </>
  );
}
