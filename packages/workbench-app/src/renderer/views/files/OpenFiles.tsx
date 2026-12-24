import { useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, type MouseEvent, useEffect, useRef } from "react";
import { Icon } from "../../ui/Icon";
import { panelId, tabId } from "../../ui/Tabs";
import { checkedBy } from "./check/check-tab";
import { iconOf } from "./icons";
import { baseName } from "./types";

export const PREFIX = "files";
export const viewerPanelId = (path: string) => panelId(PREFIX, path);

/**
 * The tabs of the open files: a roving tabindex, arrows, Home and End to move, Delete to close. A tab with unsaved text
 * has the dot before its close mark, and asks before it closes.
 */
export function OpenFiles({
  paths,
  active,
  dirty,
  onSelect,
  onClose,
  onMenu,
}: {
  paths: readonly string[];
  active: string | undefined;
  /** Whether the tab's buffer holds text not yet saved. */
  dirty(path: string): boolean;
  onSelect(path: string): void;
  onClose(path: string): void;
  onMenu(request: { path: string; x: number; y: number; opener: HTMLElement }): void;
}) {
  const { t } = useLingui();
  const list = useRef<HTMLDivElement>(null);
  // The tab being read is in view, however many are open.
  useEffect(() => {
    if (active !== undefined)
      document.getElementById(tabId(PREFIX, active))?.scrollIntoView({ inline: "nearest" });
  }, [active]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // The focused tab is the one the key acts on; `active` may lag a render behind fast key repeats.
    const focused = paths.findIndex((path) => tabId(PREFIX, path) === document.activeElement?.id);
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
      onMenu({ path, x: box.left + 24, y: box.bottom - 4, opener });
      return;
    }
    const next =
      event.key === "ArrowRight"
        ? (focused + 1) % paths.length
        : event.key === "ArrowLeft"
          ? (focused - 1 + paths.length) % paths.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? paths.length - 1
              : -1;
    const target = paths[next];
    if (target === undefined) return;
    event.preventDefault();
    onSelect(target);
    document.getElementById(tabId(PREFIX, target))?.focus();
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
        const name = check ? t`Check before submitting` : baseName(path);
        return (
          <button
            className="tab"
            role="tab"
            type="button"
            key={path}
            id={tabId(PREFIX, path)}
            title={check ? name : path}
            aria-selected={path === active}
            aria-controls={viewerPanelId(path)}
            tabIndex={path === active ? 0 : -1}
            onClick={() => onSelect(path)}
            onAuxClick={(event) => event.button === 1 && onClose(path)}
            onContextMenu={(event: MouseEvent<HTMLButtonElement>) => {
              event.preventDefault();
              onMenu({
                path,
                x: event.clientX,
                y: event.clientY,
                opener: event.currentTarget,
              });
            }}
          >
            <Icon name={check ? "list-checks" : iconOf({ kind: "file", name })} />
            <span className="trunc">{name}</span>{" "}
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
