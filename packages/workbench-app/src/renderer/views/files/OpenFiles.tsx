import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, type MouseEvent, useEffect, useRef } from "react";
import { i18n } from "../../i18n/language";
import { FileIcon } from "../../ui/FileIcon";
import { Icon } from "../../ui/Icon";
import { tabTo } from "../../ui/roving";
import { panelId, tabId } from "../../ui/Tabs";
import { tabFrom } from "../../ui/tab-from";
import { checkedBy, fileOf, isFileTab, versionIn } from "./page-tab";
import { baseName } from "./types";
import { changedAt } from "./when";

/** What a tab is called: its file, or the page about it. */
export function tabName(tab: string): string {
  if (checkedBy(tab) !== undefined) return i18n._(msg`Check before submitting`);
  const version = versionIn(tab);
  if (version === undefined) return baseName(tab);
  const [name, when] = [baseName(version.path), version.name ?? changedAt(version.at)];
  return i18n._(msg`${name}, ${when}`);
}

/**
 * The tabs of the open files: a roving tabindex, arrows, Home and End to move, Delete to close. A tab with unsaved text
 * has the dot before its close mark, and asks before it closes.
 */
export function OpenFiles({
  prefix,
  paths,
  active,
  dirty,
  onSelect,
  onClose,
  onMenu,
}: {
  /** The start of the ids of its tabs and panel. */
  prefix: string;
  paths: readonly string[];
  active: string | undefined;
  /** Whether the tab's buffer holds text not yet saved. */
  dirty(path: string): boolean;
  onSelect(path: string): void;
  onClose(path: string): void;
  onMenu?(request: { path: string; x: number; y: number; opener: HTMLElement }): void;
}) {
  const { t } = useLingui();
  const list = useRef<HTMLDivElement>(null);
  // The tab being read is in view, however many are open.
  useEffect(() => {
    if (active !== undefined)
      document.getElementById(tabId(prefix, active))?.scrollIntoView({ inline: "nearest" });
  }, [prefix, active]);

  const from = tabFrom(paths.filter(isFileTab));
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // The focused tab is the one the key acts on; `active` may lag a render behind fast key repeats.
    const focused = paths.findIndex((path) => tabId(prefix, path) === document.activeElement?.id);
    const path = paths[focused];
    if (path === undefined) return;
    if (event.key === "Delete") {
      event.preventDefault();
      onClose(path);
      return;
    }
    if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      event.preventDefault();
      const opener = document.activeElement as HTMLElement;
      const box = opener.getBoundingClientRect();
      onMenu?.({ path, x: box.left + 24, y: box.bottom - 4, opener });
      return;
    }
    const next = tabTo(event.key, focused, paths.length);
    const target = next === undefined ? undefined : paths[next];
    if (target === undefined) return;
    event.preventDefault();
    onSelect(target);
    document.getElementById(tabId(prefix, target))?.focus();
  };

  return (
    // The keys are handled on the tablist, where they bubble up from the focused tab.
    <div
      className="fx-tabs"
      role="tablist"
      aria-label={t`Open files`}
      ref={list}
      onKeyDown={onKeyDown}
    >
      {paths.map((path) => {
        const check = checkedBy(path) !== undefined;
        const name = tabName(path);
        return (
          <button
            className="tab"
            role="tab"
            type="button"
            key={path}
            id={tabId(prefix, path)}
            title={isFileTab(path) ? path : name}
            aria-selected={path === active}
            aria-controls={panelId(prefix, path)}
            tabIndex={path === active ? 0 : -1}
            onClick={() => onSelect(path)}
            onAuxClick={(event) => event.button === 1 && onClose(path)}
            onContextMenu={(event: MouseEvent<HTMLButtonElement>) => {
              event.preventDefault();
              onMenu?.({
                path,
                x: event.clientX,
                y: event.clientY,
                opener: event.currentTarget,
              });
            }}
          >
            {check ? <Icon name="list-checks" /> : <FileIcon name={baseName(fileOf(path))} />}
            <span className="trunc">{name}</span>{" "}
            {from.has(path) && <span className="tab-from">{from.get(path)}</span>}
            {dirty(path) && (
              <span
                className="mod-dot"
                role="img"
                aria-label={t`Unsaved changes`}
                title={t`Unsaved changes`}
              />
            )}
            {/* A button cannot live inside a tab: the mark is an image for the pointer, and the keyboard closes with Delete or Ctrl+W. The other tabs close with the middle button or their menu. */}
            {path === active && (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard closes the tab with Delete or Ctrl+W
              <span
                className="tab-close"
                role="img"
                aria-label={t`Close ${name}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onClose(path);
                }}
              >
                <Icon name="x" size="sm" />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
