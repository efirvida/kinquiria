import { useLingui } from "@lingui/react/macro";
import type { KeyboardEvent } from "react";
import { FileIcon } from "../../ui/FileIcon";
import { Icon } from "../../ui/Icon";
import { panelId, tabId } from "../../ui/Tabs";
import { baseName } from "../notebook/types";
import { kindOf } from "./kinds";

const PREFIX = "analysis";
/** The main region of the shown document, which its tab controls. */
export const documentPanelId = (path: string) => panelId(PREFIX, path);

/**
 * The tabs of the open scripts and notebooks, in the order they were opened: a roving tabindex, arrows, Home and End to move, Delete to close.
 * Each tab shows a close mark for the pointer (it duplicates the tab bar of the open files, Files'
 * `OpenFiles`; one shared tab bar is a later slice).
 */
export function OpenTabs({
  paths,
  active,
  onSelect,
  onClose,
  isDirty,
}: {
  paths: readonly string[];
  active: string | undefined;
  onSelect(path: string): void;
  onClose(path: string): void;
  /** Whether it has changes that are not saved: its tab says so. */
  isDirty(path: string): boolean;
}) {
  const { t } = useLingui();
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
    <div className="tabbar" role="tablist" aria-label={t`Open files`} onKeyDown={onKeyDown}>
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
            aria-description={isDirty(path) ? t`Unsaved changes` : undefined}
            aria-keyshortcuts="Delete"
            aria-selected={path === active}
            aria-controls={path === active ? documentPanelId(path) : undefined}
            tabIndex={path === active ? 0 : -1}
            onClick={() => onSelect(path)}
          >
            <FileIcon name={path} />
            <span className="tab-name">{name}</span>{" "}
            {isDirty(path) && (
              <span
                className="mod-dot"
                title={t`Unsaved changes. Ctrl+S saves; every run saves first`}
              />
            )}
            {/* For the pointer only (a button cannot live inside a tab): the keyboard closes with Delete on the tab. */}
            <span
              className="tab-close"
              aria-hidden="true"
              title={t`Close ${name}`}
              onClick={(event) => {
                event.stopPropagation();
                onClose(path);
              }}
            >
              <Icon name="x" size="sm" />
            </span>
          </button>
        );
      })}
    </div>
  );
}
