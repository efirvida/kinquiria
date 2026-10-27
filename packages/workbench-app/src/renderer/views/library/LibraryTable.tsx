import { type KeyboardEvent, useRef } from "react";
import { Icon } from "../../ui/Icon";
import { StatusLabel } from "../../ui/StatusLabel";
import type { Searchable, SourceRow } from "./types";

export const SEARCHABLE: Record<
  Searchable,
  { words: string; tone: "on" | "off"; icon: "file-text" | "file" }
> = {
  full_text: { words: "Full text", tone: "on", icon: "file-text" },
  abstract_only: { words: "Abstract only", tone: "off", icon: "file" },
  not_indexed: { words: "Not indexed", tone: "off", icon: "file" },
};

export function LibraryTable({
  title,
  rows,
  total,
  filter,
  selected,
  onFilter,
  onSelect,
  onOpen,
  onShowMore,
  onGetFullTexts,
  error,
}: {
  title: string;
  rows: readonly SourceRow[];
  total: number;
  filter: string;
  selected: string | undefined;
  onFilter(value: string): void;
  onSelect(ref: string): void;
  onOpen(ref: string): void;
  onShowMore?: () => void;
  /** Get full texts: look for the full text of every reference that has none (library.html). */
  onGetFullTexts?: () => void;
  error?: string | undefined;
}) {
  const body = useRef<HTMLTableSectionElement>(null);
  const current = rows.find((row) => row.qualifiedRef === selected) ?? rows[0];

  const move = (event: KeyboardEvent<HTMLTableRowElement>, row: SourceRow) => {
    const index = rows.findIndex((candidate) => candidate.qualifiedRef === row.qualifiedRef);
    const target =
      event.key === "ArrowDown"
        ? rows[index + 1]
        : event.key === "ArrowUp"
          ? rows[index - 1]
          : event.key === "Home"
            ? rows[0]
            : event.key === "End"
              ? rows.at(-1)
              : undefined;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onOpen(row.qualifiedRef);
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      if (!target) return;
      onSelect(target.qualifiedRef);
      body.current
        ?.querySelector<HTMLElement>(`[data-ref="${CSS.escape(target.qualifiedRef)}"]`)
        ?.focus();
    }
  };

  return (
    <>
      <div className="toolbar" role="toolbar" aria-label="Library filters">
        <div className="field">
          <Icon name="search" />
          <input
            className="input"
            type="search"
            placeholder="Filter this library"
            aria-label="Filter this library"
            value={filter}
            onChange={(event) => onFilter(event.target.value)}
          />
        </div>
        <span className="grow" />
        <span className="meta tnum" title={`${rows.length} of ${total} shown`}>
          {rows.length === total ? `${total}` : `${rows.length} of ${total}`}
        </span>
        {onGetFullTexts !== undefined && (
          <button
            className="btn btn-sm btn-ghost btn-icon"
            type="button"
            aria-haspopup="dialog"
            aria-label="Get full texts…"
            title="Get full texts: look for the full text of every reference that has none"
            onClick={onGetFullTexts}
          >
            <Icon name="download" />
          </button>
        )}
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region */}
      <section className="table-scroll" aria-label="References" tabIndex={0}>
        {error !== undefined && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {error}
          </p>
        )}
        {/* A grid: rows are selected with the arrow keys and opened with Enter. */}
        {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: a grid of references selected with the arrow keys */}
        <table className="table" role="grid" aria-label={`References in ${title}`}>
          <colgroup>
            <col />
            <col className="col-author" />
            <col className="col-year" />
            <col className="col-library" />
            <col className="col-pdf" />
            <col className="col-search" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Title</th>
              <th scope="col">First author</th>
              <th scope="col" className="r">
                Year
              </th>
              <th scope="col">Library</th>
              <th scope="col">PDF</th>
              <th scope="col">Searchable</th>
            </tr>
          </thead>
          <tbody ref={body}>
            {rows.map((row) => {
              const state = SEARCHABLE[row.searchable];
              const isSelected = row.qualifiedRef === current?.qualifiedRef;
              return (
                <tr
                  key={row.qualifiedRef}
                  data-ref={row.qualifiedRef}
                  aria-selected={isSelected}
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => onOpen(row.qualifiedRef)}
                  onKeyDown={(event) => move(event, row)}
                  onFocus={() => onSelect(row.qualifiedRef)}
                >
                  <td className="cell-title" title={row.title}>
                    {row.title}
                  </td>
                  <td>{row.firstAuthor ?? ""}</td>
                  <td className="r">{row.year ?? ""}</td>
                  <td>
                    <span
                      className="chip lib-chip"
                      title={`${row.libraryName} · id ${row.libraryId}`}
                    >
                      <Icon name="library" />
                      {row.libraryName}
                    </span>
                  </td>
                  <td>
                    {row.pdf === "attached" ? (
                      <StatusLabel tone="on" icon="paperclip">
                        Attached
                      </StatusLabel>
                    ) : (
                      <StatusLabel tone="off" icon="minus-circle">
                        None
                      </StatusLabel>
                    )}
                  </td>
                  <td>
                    <StatusLabel tone={state.tone} icon={state.icon}>
                      {state.words}
                    </StatusLabel>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && (
          <p className="empty">
            {filter === "" ? "No references in this library yet." : "Nothing matches this filter."}
          </p>
        )}
        {onShowMore && rows.length < total && (
          <p className="more">
            <button className="btn btn-sm" type="button" onClick={onShowMore}>
              Show more
            </button>
          </p>
        )}
      </section>
    </>
  );
}
