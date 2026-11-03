import { type KeyboardEvent, useRef } from "react";
import { Icon } from "../../ui/Icon";
import { tabId } from "../../ui/Tabs";
import { isTex } from "./types";

const PREFIX = "files";

/**
 * The open files as the mockup draws them: only the tab being read has a close mark, a file with
 * unsaved changes has a dot. Arrows, Home and End move between tabs; Delete closes the focused one.
 */
export function OpenTabs({
  paths,
  active,
  label,
  isDirty,
  onSelect,
  onClose,
}: {
  paths: readonly string[];
  active: string | undefined;
  label(path: string): string;
  isDirty(path: string): boolean;
  onSelect(path: string): void;
  onClose(path: string): void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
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
    <div
      className="tablist-flat"
      role="tablist"
      aria-label="Open files"
      ref={list}
      onKeyDown={onKeyDown}
    >
      {paths.map((path) => (
        <button
          className="tab"
          role="tab"
          type="button"
          key={path}
          id={tabId(PREFIX, path)}
          title={path}
          aria-selected={path === active}
          tabIndex={path === active ? 0 : -1}
          onClick={() => onSelect(path)}
        >
          <Icon name={isTex(path) ? "file-code" : "file-text"} />
          {label(path)}{" "}
          {path === active && (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the mockup's close mark is an image (role img) inside the tab, closed by Delete from the keyboard
            <span
              className="tab-close"
              role="img"
              aria-label={`Close ${label(path)}`}
              onClick={(event) => {
                event.stopPropagation();
                onClose(path);
              }}
            >
              <Icon name="x" size="sm" />
            </span>
          )}
          {isDirty(path) && (
            <span
              className="mod-dot"
              title="Unsaved changes"
              role="img"
              aria-label="Unsaved changes"
            />
          )}
        </button>
      ))}
    </div>
  );
}
