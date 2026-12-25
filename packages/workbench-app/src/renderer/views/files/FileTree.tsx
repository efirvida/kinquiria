import { useLingui } from "@lingui/react/macro";
import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { FileIcon } from "../../ui/FileIcon";
import { Icon } from "../../ui/Icon";
import type { Entry } from "./types";
import { isGenerated, type Row } from "./useFileTree";

export interface MenuRequest {
  entry: Entry;
  x: number;
  y: number;
  /** What had focus, to give it back when the menu closes. */
  opener: HTMLElement;
}

/** The marks at the end of a row: made by the application, or changed since the last snapshot. */
function Trail({ entry, folded }: { entry: Entry; folded: boolean }) {
  const { t } = useLingui();
  if (isGenerated(entry)) {
    const library = /\.bib$/i.test(entry.name);
    return (
      <span className="trail">
        <span
          className="tag"
          title={
            library
              ? t`Made from the library. Change the library, not this file.`
              : t`Made by the build. Your changes here would be lost.`
          }
        >
          {library ? t`made from the library` : t`made by the build`}
        </span>
      </span>
    );
  }
  if (entry.status === undefined || (entry.kind === "dir" && !folded)) return null;
  const [label, title] =
    entry.kind === "dir" && entry.status === "modified"
      ? [t`has changed files`, t`Has changed files`]
      : entry.status === "modified"
        ? [t`changed`, t`Changed since the last snapshot`]
        : [t`new`, t`New, not yet in a snapshot`];
  return (
    <span className="trail">
      <span
        className={entry.status === "new" ? "vc vc-new" : "vc vc-mod"}
        role="img"
        aria-label={label}
        title={title}
      />
    </span>
  );
}

/**
 * The project tree as a WAI-ARIA tree: one flat list of treeitems with levels, a roving tabindex, and the arrow keys. It
 * reads only props; the container owns what is expanded and open.
 */
export function FileTree({
  rows,
  selected,
  onToggle,
  onOpen,
  onOpenAside,
  onMenu,
  onRename,
  onDelete,
  onCopyPath,
  onFocusRow,
  focusTo,
}: {
  rows: readonly Row[];
  selected: string | undefined;
  onToggle(entry: Entry): void;
  onOpen(entry: Entry): void;
  /** Ctrl+Enter on a file. */
  onOpenAside(entry: Entry): void;
  onMenu(request: MenuRequest): void;
  /** F2, Del and Ctrl+Alt+C on the focused row: the keys the menu shows beside Rename…, Delete… and Copy path. */
  onRename(entry: Entry): void;
  onDelete(entry: Entry): void;
  onCopyPath(entry: Entry): void;
  /** The row the keyboard is on: a new file goes in its folder. */
  onFocusRow(entry: Entry): void;
  /** Give the keyboard focus to this row once it is there (after a rename or a cancelled one); a new object asks again. */
  focusTo?: { path: string } | undefined;
}) {
  const { t } = useLingui();
  const items = useRef(new Map<string, HTMLLIElement>());
  const [focused, setFocused] = useState<string>();
  const here = (path: string | undefined) => rows.some((row) => row.entry.path === path);
  const tabStop = here(focused) ? focused : here(selected) ? selected : rows[0]?.entry.path;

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

  const onKeyDown = (event: KeyboardEvent<HTMLLIElement>, index: number) => {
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
        const parent = entry.path.slice(0, Math.max(0, entry.path.lastIndexOf("/")));
        focusRow(rows.find((candidate) => candidate.entry.path === parent));
      }
    } else if (event.key === "Enter" || event.key === " ") {
      if (isDir) onToggle(entry);
      else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) onOpenAside(entry);
      else onOpen(entry);
    } else if (event.key === "F2") onRename(entry);
    else if (event.key === "Delete") onDelete(entry);
    else if (event.key.toLowerCase() === "c" && event.ctrlKey && event.altKey) onCopyPath(entry);
    else if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      const box = event.currentTarget.getBoundingClientRect();
      onMenu({ entry, x: box.left + 24, y: box.bottom - 4, opener: event.currentTarget });
    } else handled = false;
    if (handled) event.preventDefault();
  };

  const onContextMenu = (event: MouseEvent<HTMLLIElement>, entry: Entry) => {
    event.preventDefault();
    event.currentTarget.focus();
    onMenu({ entry, x: event.clientX, y: event.clientY, opener: event.currentTarget });
  };

  return (
    // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws the tree as a list
    <ul className="tree" role="tree" aria-label={t`Project files`}>
      {rows.map((row, index) => {
        const { entry } = row;
        const isDir = entry.kind === "dir";
        return (
          <li
            key={entry.path}
            ref={(element) => {
              if (element) items.current.set(entry.path, element);
              else items.current.delete(entry.path);
            }}
            className="tree-row"
            // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws the rows as list items
            role="treeitem"
            aria-level={row.level}
            aria-setsize={row.siblings}
            aria-posinset={row.position}
            aria-expanded={isDir ? row.expanded : undefined}
            aria-selected={entry.path === selected}
            tabIndex={entry.path === tabStop ? 0 : -1}
            style={{ "--lvl": row.level - 1 } as CSSProperties}
            onFocus={() => {
              setFocused(entry.path);
              onFocusRow(entry);
            }}
            onClick={() => (isDir ? onToggle(entry) : onOpen(entry))}
            onContextMenu={(event) => onContextMenu(event, entry)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {isDir ? (
              <Icon name={row.expanded ? "chevron-down" : "chevron-right"} className="twisty" />
            ) : (
              <span className="twisty-gap" />
            )}
            <FileIcon name={entry.name} folder={isDir} open={row.expanded} />
            <span className="label">{entry.name}</span>
            <Trail entry={entry} folded={!row.expanded} />
          </li>
        );
      })}
    </ul>
  );
}
