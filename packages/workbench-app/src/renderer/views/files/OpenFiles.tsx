import { type KeyboardEvent, useRef } from "react";
import { Icon } from "../../ui/Icon";
import { panelId, tabId } from "../../ui/Tabs";
import { iconOf } from "./FileTree";
import { baseName } from "./types";

export const PREFIX = "files";
export const viewerPanelId = (path: string) => panelId(PREFIX, path);

/**
 * The tabs of the open files: a roving tabindex, arrows, Home and End to move, Delete to close.
 * Each tab shows a close mark for the pointer; a tab with unsaved text shows the dot in its place, and asks before it closes.
 */
export function OpenFiles({
  paths,
  active,
  dirty,
  onSelect,
  onClose,
}: {
  paths: readonly string[];
  active: string | undefined;
  /** Whether the tab's buffer holds text not yet saved. */
  dirty(path: string): boolean;
  onSelect(path: string): void;
  onClose(path: string): void;
}) {
  const list = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // The focused tab is the one the key acts on; `active` may lag a render behind fast key repeats.
    const focused = paths.findIndex((path) => tabId(PREFIX, path) === document.activeElement?.id);
    if (focused < 0) return;
    if (event.key === "Delete") {
      event.preventDefault();
      onClose(paths[focused] as string);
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
    <div className="tabbar" role="tablist" aria-label="Open files" ref={list} onKeyDown={onKeyDown}>
      {paths.map((path) => {
        const name = baseName(path);
        return (
          <button
            className="tab"
            role="tab"
            type="button"
            key={path}
            id={tabId(PREFIX, path)}
            title={path}
            aria-selected={path === active}
            aria-controls={viewerPanelId(path)}
            // The dot is drawn as the other Files mockups draw it, with no name: the state is said in words here, and the tab's name stays the file's.
            aria-description={dirty(path) ? "Unsaved changes" : undefined}
            tabIndex={path === active ? 0 : -1}
            onClick={() => onSelect(path)}
          >
            <Icon name={iconOf({ kind: "file", name })} />
            {name}{" "}
            {dirty(path) ? (
              // files-text.html: a tab with unsaved changes shows the dot where the close mark is.
              <span className="mod-dot" title="Unsaved changes" />
            ) : (
              // files.html: the mark is an image named "Close <file>" inside the tab, so the tab's name carries it.
              // A button cannot live inside a tab; the keyboard closes with Delete or Ctrl+W.
              // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard closes the tab with Delete or Ctrl+W (files.html)
              <span
                className="tab-close"
                role="img"
                aria-label={`Close ${name}`}
                title={`Close ${name}`}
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
