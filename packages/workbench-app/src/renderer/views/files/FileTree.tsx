import { useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, type MouseEvent, useEffect, useRef } from "react";
import { FileIcon } from "../../ui/FileIcon";
import type { Modifiers } from "../../ui/selection";
import { Tree, TreeRow, Twisty } from "../../ui/Tree";
import { NameField, type NameFieldProps } from "./NameField";
import { type NamingPlace, namingRow } from "./naming-row";
import type { Entry } from "./types";
import { isGenerated, type Row } from "./useFileTree";

export interface MenuRequest {
  entry: Entry;
  x: number;
  y: number;
  /** What had focus, to give it back when the menu closes. */
  opener: HTMLElement;
}

/** A name that is asked for in the tree, and where. */
export interface TreeNaming extends Omit<NameFieldProps, "row"> {
  readonly at: NamingPlace;
  onLeave(): void;
}

/** Several files at once, as in VS Code (ADR-0109). */
export interface TreeSeveral {
  /** The ones selected, when they are more than one. */
  readonly picked: ReadonlySet<string>;
  /** The ones cut, until they are pasted. */
  readonly cut: ReadonlySet<string>;
  /** The folder on which something is being dragged. */
  readonly over: string | undefined;
  onPick(path: string, from: string, modifiers: Modifiers): void;
  onAll(): void;
  /** Only this one, or none. */
  onOnly(path?: string): void;
  onCopy(entry: Entry, cut: boolean): void;
  onPaste(entry: Entry): void;
  onUndo(): void;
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
  label,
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
  naming,
  several,
}: {
  /** What files they are; without it, those of the project. */
  label?: string;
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
  naming?: TreeNaming | undefined;
  several?: TreeSeveral | undefined;
}) {
  const { t } = useLingui();
  const items = useRef(new Map<string, HTMLLIElement>());
  useEffect(() => {
    if (focusTo === undefined) return;
    // The row may not be listed yet (a renamed entry arrives with the server's next listing): look for it a few times.
    let tries = 0;
    const timer = setInterval(() => {
      // Who types something by now keeps the keyboard.
      if (document.activeElement instanceof HTMLInputElement) return clearInterval(timer);
      const element = items.current.get(focusTo.path);
      element?.focus();
      if (element !== undefined || ++tries > 40) clearInterval(timer);
    }, 50);
    return () => clearInterval(timer);
  }, [focusTo]);

  /** The keys of several files; whether this was one of them. */
  const onSeveral = (event: KeyboardEvent, entry: Entry, act: TreeSeveral): boolean => {
    const key = event.key.toLowerCase();
    if (event.altKey) return false;
    if (event.shiftKey && (key === "arrowdown" || key === "arrowup")) {
      const at = rows.findIndex((row) => row.entry.path === entry.path);
      const next = rows[at + (key === "arrowdown" ? 1 : -1)]?.entry.path;
      if (next !== undefined) {
        items.current.get(next)?.focus();
        act.onPick(next, entry.path, { range: true });
      }
      return true;
    }
    if (key === "escape" && (act.picked.size > 0 || act.cut.size > 0)) act.onOnly();
    else if (!(event.ctrlKey || event.metaKey) || event.shiftKey) return false;
    else if (key === " ") act.onPick(entry.path, entry.path, { toggle: true });
    else if (key === "a") act.onAll();
    else if (key === "c" || key === "x") act.onCopy(entry, key === "x");
    else if (key === "v") act.onPaste(entry);
    else if (key === "z") act.onUndo();
    else return false;
    return true;
  };

  /** The keys of a file, beside those of every tree. */
  const onKeyDown = (event: KeyboardEvent<HTMLLIElement>, entry: Entry) => {
    const { key, ctrlKey } = event;
    if (several !== undefined && onSeveral(event, entry, several)) return event.preventDefault();
    if (key === "Enter" && (ctrlKey || event.metaKey) && entry.kind !== "dir") onOpenAside(entry);
    else if (key === "F2") onRename(entry);
    else if (key === "Delete") onDelete(entry);
    else if (key.toLowerCase() === "c" && ctrlKey && event.altKey) onCopyPath(entry);
    else if (key === "ContextMenu" || (key === "F10" && event.shiftKey)) {
      const box = event.currentTarget.getBoundingClientRect();
      onMenu({ entry, x: box.left + 24, y: box.bottom - 4, opener: event.currentTarget });
    } else return;
    event.preventDefault();
  };

  const onContextMenu = (event: MouseEvent<HTMLLIElement>, entry: Entry) => {
    event.preventDefault();
    event.currentTarget.focus();
    onMenu({ entry, x: event.clientX, y: event.clientY, opener: event.currentTarget });
  };

  const asked = naming && namingRow(rows, naming.at);
  const field = naming && asked && (
    <NameField key={JSON.stringify(naming.at)} {...naming} row={asked} />
  );
  return (
    <Tree label={label ?? t`Project files`} several={several !== undefined || undefined}>
      {/* One list, so that a folder that is read while a name is typed moves the field and does not begin it again. */}
      {rows.flatMap((row, at) => {
        const here = asked?.index === at;
        if (here && asked.instead) return field;
        const { entry } = row;
        const isDir = entry.kind === "dir";
        const open = isDir ? row.expanded : undefined;
        const drawn = (
          <TreeRow
            key={entry.path}
            ref={(element) => {
              if (element) items.current.set(entry.path, element);
              else items.current.delete(entry.path);
            }}
            level={row.level}
            indent
            aria-setsize={row.siblings}
            aria-posinset={row.position}
            open={open}
            selected={
              several !== undefined && several.picked.size > 0
                ? several.picked.has(entry.path)
                : entry.path === selected
            }
            className={
              [
                several?.cut.has(entry.path) === true && "is-cut",
                isDir && several?.over === entry.path && "is-drop",
              ]
                .filter(Boolean)
                .join(" ") || undefined
            }
            data-path={entry.path}
            draggable={several !== undefined || undefined}
            onMouseDown={(event) => {
              // Shift selects rows, not their text.
              if (event.shiftKey) event.preventDefault();
            }}
            onClickCapture={(event) => {
              const toggle = event.ctrlKey || event.metaKey;
              if (several === undefined || (!toggle && !event.shiftKey)) return;
              event.stopPropagation();
              const last = document.activeElement?.getAttribute("data-path");
              event.currentTarget.focus();
              several.onPick(entry.path, last ?? selected ?? entry.path, {
                toggle,
                range: event.shiftKey,
              });
            }}
            onFocus={() => onFocusRow(entry)}
            onPick={() => {
              several?.onOnly(entry.path);
              if (isDir) onToggle(entry);
              else onOpen(entry);
            }}
            onTurn={() => onToggle(entry)}
            onContextMenu={(event) => onContextMenu(event, entry)}
            onKeyDown={(event) => onKeyDown(event, entry)}
          >
            <Twisty open={open} />
            <FileIcon name={entry.name} folder={isDir} open={row.expanded} />
            <span className="label">{entry.name}</span>
            <Trail entry={entry} folded={!row.expanded} />
          </TreeRow>
        );
        const last = at === rows.length - 1 && asked?.index === rows.length;
        return here ? [field, drawn] : last ? [drawn, field] : drawn;
      })}
      {rows.length === 0 && field}
    </Tree>
  );
}
