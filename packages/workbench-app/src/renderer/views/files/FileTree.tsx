import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { Icon, type IconName } from "../../ui/Icon";
import { NewEntryRow } from "./NewEntryRow";
import type { NewKind } from "./newEntry";
import type { Entry, Vcs } from "./types";
import type { Row } from "./useFileTree";

const CODE = /\.(tex|bib|py|js|ts|tsx|json|ya?ml|toml|sh|r|jl|ipynb)$/i;
const IMAGE = /\.(png|jpe?g|gif|webp|svg)$/i;
const TABLE = /\.(csv|tsv)$/i;
const TEXT = /\.(md|txt|rst)$/i;

export function iconOf(entry: Pick<Entry, "kind" | "name">, open = false): IconName {
  if (entry.kind === "dir") return open ? "folder-open" : "folder";
  if (TABLE.test(entry.name)) return "table";
  if (IMAGE.test(entry.name)) return "image";
  if (/\.pdf$/i.test(entry.name)) return "book-open";
  if (CODE.test(entry.name)) return "file-code";
  return TEXT.test(entry.name) ? "file-text" : "file";
}

const MARKER = {
  modified: { className: "vc vc-mod", title: "Modified since the last commit" },
  new: { className: "vc vc-new", title: "New, not yet committed" },
} as const;

export interface MenuRequest {
  entry: Entry;
  x: number;
  y: number;
  /** What had focus, to give it back when the menu closes. */
  opener: HTMLElement;
}

/**
 * The project tree as a WAI-ARIA tree: one flat list of treeitems with levels, a roving tabindex,
 * and the arrow keys. It reads only props; the container owns what is expanded and open.
 */
export function FileTree({
  rows,
  selected,
  onToggle,
  onOpen,
  onMenu,
  onRename,
  onDelete,
  onCopyPath,
  creating,
  renaming,
  focusTo,
}: {
  rows: readonly Row[];
  selected: string | undefined;
  onToggle(entry: Entry): void;
  onOpen(entry: Entry): void;
  onMenu(request: MenuRequest): void;
  /** F2, Del and Ctrl+Alt+C on the focused row: the keys the menu shows beside Rename…, Delete… and Copy path. */
  onRename(entry: Entry): void;
  onDelete(entry: Entry): void;
  onCopyPath(entry: Entry): void;
  /** A name being typed: the row appears first under `dir` ("" is the root) and answers `submit` or `cancel`. */
  creating?:
    | {
        kind: NewKind;
        dir: string;
        submit(name: string): Promise<string | undefined>;
        cancel(): void;
      }
    | undefined;
  /** The entry whose row is a name being typed over its own (files-tree-actions.html). */
  renaming?:
    | {
        path: string;
        submit(name: string): Promise<string | undefined>;
        cancel(): void;
      }
    | undefined;
  /** Give the keyboard focus to this row once it is there (after a rename or a cancelled one); a new object asks again. */
  focusTo?: { path: string } | undefined;
}) {
  const items = useRef(new Map<string, HTMLDivElement>());
  const [focused, setFocused] = useState<string>();
  const tabStop = rows.some((row) => row.entry.path === focused) ? focused : rows[0]?.entry.path;

  const focusRow = (row: Row | undefined) => row && items.current.get(row.entry.path)?.focus();
  useEffect(() => {
    if (focusTo === undefined) return;
    // The row may not be listed yet (a renamed entry arrives with the server's next listing): look for it a few times.
    let tries = 0;
    const timer = setInterval(() => {
      const element = items.current.get(focusTo.path);
      element?.focus();
      if (element !== undefined || ++tries > 40) clearInterval(timer);
    }, 50);
    return () => clearInterval(timer);
  }, [focusTo]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>, index: number) => {
    if (event.target !== event.currentTarget) return;
    const row = rows[index];
    if (!row) return;
    const { entry } = row;
    const isDir = entry.kind === "dir";
    const next = rows[index + 1];
    let handled = true;
    if (event.key === "ArrowDown") focusRow(next);
    else if (event.key === "ArrowUp") focusRow(rows[index - 1]);
    else if (event.key === "Home") focusRow(rows[0]);
    else if (event.key === "End") focusRow(rows[rows.length - 1]);
    else if (event.key === "ArrowRight") {
      if (isDir && !row.expanded) onToggle(entry);
      else if (isDir && next && next.level > row.level) focusRow(next);
    } else if (event.key === "ArrowLeft") {
      if (isDir && row.expanded) onToggle(entry);
      else {
        const parent = entry.path.includes("/")
          ? entry.path.slice(0, entry.path.lastIndexOf("/"))
          : "";
        focusRow(rows.find((candidate) => candidate.entry.path === parent));
      }
    } else if ((event.key === "Enter" && !event.ctrlKey) || event.key === " ") {
      if (isDir) onToggle(entry);
      else onOpen(entry);
    } else if (event.key === "F2") onRename(entry);
    else if (event.key === "Delete") onDelete(entry);
    else if (event.key.toLowerCase() === "c" && event.ctrlKey && event.altKey) onCopyPath(entry);
    else if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      const box = event.currentTarget.getBoundingClientRect();
      onMenu({ entry, x: box.left + 24, y: box.bottom, opener: event.currentTarget });
    } else handled = false;
    if (handled) event.preventDefault();
  };

  const onContextMenu = (event: MouseEvent<HTMLDivElement>, entry: Entry) => {
    event.preventDefault();
    event.currentTarget.focus();
    onMenu({ entry, x: event.clientX, y: event.clientY, opener: event.currentTarget });
  };

  const nameRow = creating && (
    <NewEntryRow
      key="new-entry"
      kind={creating.kind}
      level={
        creating.dir === ""
          ? 1
          : (rows.find((row) => row.entry.path === creating.dir)?.level ?? 0) + 1
      }
      onSubmit={creating.submit}
      onCancel={creating.cancel}
    />
  );
  return (
    <div className="tree" role="tree" aria-label="Project files">
      {creating?.dir === "" && nameRow}
      {rows.map((row, index) => {
        const { entry } = row;
        const isDir = entry.kind === "dir";
        const marker = entry.status === undefined ? undefined : MARKER[entry.status];
        if (renaming?.path === entry.path)
          return (
            <NewEntryRow
              key={entry.path}
              kind={entry.kind === "dir" ? "folder" : "file"}
              level={row.level}
              rename={entry.name}
              icon={iconOf(entry, row.expanded)}
              onSubmit={renaming.submit}
              onCancel={renaming.cancel}
            />
          );
        return [
          <div
            key={entry.path}
            ref={(element) => {
              if (element) items.current.set(entry.path, element);
              else items.current.delete(entry.path);
            }}
            className="tree-row"
            role="treeitem"
            aria-level={row.level}
            aria-setsize={row.siblings}
            aria-posinset={row.position}
            aria-expanded={isDir ? row.expanded : undefined}
            aria-selected={entry.path === selected}
            tabIndex={entry.path === tabStop ? 0 : -1}
            style={{ "--lvl": row.level - 1 } as CSSProperties}
            onFocus={() => setFocused(entry.path)}
            onClick={() => (isDir ? onToggle(entry) : onOpen(entry))}
            onContextMenu={(event) => onContextMenu(event, entry)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {isDir ? (
              <Icon name={row.expanded ? "chevron-down" : "chevron-right"} size="sm" />
            ) : (
              <span className="twisty-gap" />
            )}
            <Icon name={iconOf(entry, row.expanded)} />
            <span className="label">{isDir ? `${entry.name}/` : entry.name}</span>
            {((marker && entry.status) || entry.generated) && (
              <span className="trail">
                {entry.generated && (
                  <span
                    className="tag"
                    title="Generated from the library. Edit the library, not this file."
                  >
                    generated
                  </span>
                )}
                {marker && entry.status && (
                  <span
                    className={marker.className}
                    role="img"
                    aria-label={entry.status}
                    title={marker.title}
                  />
                )}
              </span>
            )}
          </div>,
          creating && creating.dir !== "" && creating.dir === entry.path ? nameRow : null,
        ];
      })}
    </div>
  );
}

/** What the markers mean. Shown only for a project under git. */
export function TreeLegend({
  vcs,
  changes,
}: {
  vcs: Vcs | undefined;
  changes: { modified: number; new: number };
}) {
  if (vcs !== "git") return null;
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: files.html names the legend with aria-label
    <div className="tree-legend" aria-label="Legend">
      <span title="Modified since the last snapshot">
        <span className="vc vc-mod" aria-hidden="true" />
        Modified {changes.modified}
      </span>
      <span title="New since the last snapshot">
        <span className="vc vc-new" aria-hidden="true" />
        New {changes.new}
      </span>
    </div>
  );
}
