import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, type MouseEvent, useRef, useState } from "react";
import { noteHref } from "../../route";
import { Icon } from "../../ui/Icon";
import { Menu, type MenuPoint, type MenuRow } from "../../ui/Menu";
import { useEndInSight } from "../../ui/useEndInSight";
import { TagChips } from "./NoteParts";
import { KIND } from "./note-kind";
import { kindOfNote, type NoteEntry, type SortKey } from "./note-list";
import type { TagSuggestions } from "./note-tags";
import { noteWhen } from "./when";

export type Column = "tags" | "used" | "on" | "by" | "when";
export const COLUMNS: readonly Column[] = ["tags", "used", "on", "by", "when"];
const WIDTH: Record<Column, string> = {
  tags: "35%",
  used: "72px",
  on: "18%",
  by: "92px",
  when: "112px",
};
/** The rows that are drawn first, and how many more each time the end is near. */
const ROWS = 80;
/** The tags a row shows; the rest are a number, and its title. */
const TAGS = 2;

/** The names of the columns, in the table's head and in the menu that chooses them. */
export function useColumnNames(): Record<Column, string> {
  const { t } = useLingui();
  return {
    tags: t`Tags`,
    used: t`Used in`,
    on: t`Belongs to`,
    by: t`Written by`,
    when: t`Updated`,
  };
}

/**
 * The notes as a table (notes-page.js): one row each, chosen with the pointer or the keys, one or several. Enter and a
 * double click open the note.
 */
export function NotesTable({
  notes,
  columns,
  sort,
  onSort,
  selected,
  anchor,
  onSelect,
  suggestions,
  rowsOf,
  onNew,
  onRename,
  onRemove,
  onClear,
}: {
  notes: readonly NoteEntry[];
  columns: ReadonlySet<Column>;
  sort: SortKey;
  onSort(sort: SortKey): void;
  selected: readonly string[];
  /** The row the keys go on from. */
  anchor: string | undefined;
  onSelect(paths: readonly string[], anchor: string): void;
  suggestions: TagSuggestions;
  rowsOf(note: NoteEntry): readonly MenuRow[];
  onNew(): void;
  onRename(note: NoteEntry): void;
  onRemove(note: NoteEntry): void;
  /** Clears the search and the filters, which left nothing. */
  onClear(): void;
}) {
  const { t, i18n } = useLingui();
  const names = useColumnNames();
  const body = useRef<HTMLTableSectionElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [asked, setAsked] = useState(ROWS);
  const [menu, setMenu] = useState<{ note: NoteEntry; at: MenuPoint; from: HTMLElement }>();
  const shown = COLUMNS.filter((column) => columns.has(column));
  const paths = notes.map(({ path }) => path);
  const entry = anchor !== undefined && paths.includes(anchor) ? anchor : paths[0];
  // The row the keys go on from is always there, however far it is.
  const drawn = Math.max(asked, entry === undefined ? 0 : paths.indexOf(entry) + 1);
  const end = useEndInSight(
    scroller,
    drawn,
    drawn < notes.length ? () => setAsked(drawn + ROWS) : undefined,
  );
  const open = (path: string) => {
    window.location.hash = noteHref(path);
  };
  const focus = (path: string) =>
    requestAnimationFrame(() =>
      body.current?.querySelector<HTMLElement>(`tr[data-path="${CSS.escape(path)}"]`)?.focus(),
    );

  const click = (event: MouseEvent, path: string) => {
    if (event.shiftKey) {
      const [a, b] = [paths.indexOf(entry ?? path), paths.indexOf(path)];
      onSelect(paths.slice(Math.min(a, b), Math.max(a, b) + 1), entry ?? path);
    } else if (event.ctrlKey || event.metaKey)
      onSelect(
        selected.includes(path) ? selected.filter((one) => one !== path) : [...selected, path],
        path,
      );
    else onSelect([path], path);
  };
  const key = (event: KeyboardEvent, note: NoteEntry) => {
    if (event.target !== event.currentTarget) return;
    const at = paths.indexOf(note.path);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: paths.length - 1 }[event.key];
    if (to !== undefined) {
      const path = paths[Math.max(0, Math.min(paths.length - 1, to))] as string;
      onSelect(event.shiftKey ? [...new Set([...selected, path])] : [path], path);
      focus(path);
    } else if (event.ctrlKey || event.metaKey || event.altKey) return;
    else if (event.key === "Enter") open(note.path);
    else if (event.key === "F2") onRename(note);
    else if (event.key === "Delete") onRemove(note);
    else if (event.key === "n") onNew();
    else return;
    event.preventDefault();
  };
  const head = (column: "title" | Column, label: string) => {
    const on = column === sort;
    return (
      <th
        key={column}
        scope="col"
        className={column === "used" ? "r" : undefined}
        aria-sort={on ? (column === "title" ? "ascending" : "descending") : undefined}
      >
        {column === "title" || column === "used" || column === "when" ? (
          <button type="button" onClick={() => onSort(column)}>
            {label}
            {on && <Icon name={column === "title" ? "arrow-up" : "arrow-down"} />}
          </button>
        ) : (
          label
        )}
      </th>
    );
  };
  const cell = (note: NoteEntry, column: Column) => {
    switch (column) {
      case "tags": {
        const [suggested] = note.suggested ?? [];
        const room = suggested === undefined ? TAGS : TAGS - 1;
        return (
          <div className="notes-tags">
            {suggested !== undefined && (
              <span
                className="tag tag-proposed"
                title={t`Suggested by the agent. Accept or reject it in Details.`}
              >
                <Icon name="sparkle" />
                {suggested.label}
              </span>
            )}
            <TagChips tags={note.tags.slice(0, room)} suggestions={suggestions} />
            {note.tags.length > room && (
              <span className="meta" title={note.tags.join(", ")}>
                +{note.tags.length - room}
              </span>
            )}
          </div>
        );
      }
      case "used":
        return note.uses;
      case "on":
        return note.place?.label;
      case "by":
        return note.by === "agent" ? t`The agent` : t`You`;
      case "when":
        return noteWhen(note.updated);
    }
  };
  return (
    <div className="table-scroll" ref={scroller}>
      <table
        className="table is-two-line notes-table"
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: rows are chosen with the keys, so the table is a grid (docs/design/mockups/notes.html)
        role="grid"
        aria-label={t`Notes`}
        aria-multiselectable="true"
      >
        <colgroup>
          <col />
          {shown.map((column) => (
            <col key={column} style={{ width: WIDTH[column] }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {head("title", t`Title`)}
            {shown.map((column) => head(column, names[column]))}
          </tr>
        </thead>
        <tbody ref={body}>
          {notes.slice(0, drawn).map((note) => {
            const kind = KIND[kindOfNote(note)];
            const under = [note.place?.label, note.by === "agent" ? t`by the agent` : undefined]
              .filter((part) => part !== undefined)
              .join(" · ");
            return (
              <tr
                key={note.path}
                data-path={note.path}
                aria-selected={selected.includes(note.path)}
                tabIndex={note.path === entry ? 0 : -1}
                onClick={(event) => click(event, note.path)}
                onDoubleClick={() => open(note.path)}
                onKeyDown={(event) => key(event, note)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  if (!selected.includes(note.path)) onSelect([note.path], note.path);
                  setMenu({
                    note,
                    at: { x: event.clientX, y: event.clientY },
                    from: event.currentTarget,
                  });
                }}
              >
                <td>
                  <span className="cell-lead">
                    <Icon name={kind.icon} label={i18n._(kind.name)} />
                    <span className="notes-title">
                      <span className="cell-title">{note.title}</span>
                      {under !== "" && <span className="cell-meta">{under}</span>}
                    </span>
                  </span>
                </td>
                {shown.map((column) => (
                  <td key={column} className={column === "used" ? "r" : undefined}>
                    {cell(note, column)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <div ref={end} />
      {notes.length === 0 && (
        <p className="notes-none">
          <Trans>No note matches.</Trans>{" "}
          <button className="btn btn-ghost btn-sm" type="button" onClick={onClear}>
            <Trans>Clear search and filters</Trans>
          </button>
        </p>
      )}
      {menu !== undefined && (
        <Menu
          key={menu.note.path}
          label={t`Note`}
          at={menu.at}
          rows={[
            {
              label: t`Open`,
              icon: "file-text",
              keys: t`Enter`,
              run: () => open(menu.note.path),
            },
            ...rowsOf(menu.note),
          ]}
          onClose={(refocus) => {
            setMenu(undefined);
            if (refocus) menu.from.focus();
          }}
        />
      )}
    </div>
  );
}
