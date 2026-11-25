import { type KeyboardEvent, useEffect, useRef } from "react";
import { Icon } from "../../ui/Icon";
import type { Entry } from "./types";

const WIDTH = 232;
const HEIGHT = 168;

/**
 * The context menu of a folder. It lists only what is built (ADR-0013 decision 19 and the
 * identity's "Context menus"): importing the folder's PDFs and copying its path.
 */
export function FolderMenu({
  entry,
  x,
  y,
  onImport,
  onCopy,
  onNew,
  onClose,
}: {
  entry: Entry;
  x: number;
  y: number;
  onImport(): void;
  onCopy(): void;
  /** New file… and New folder… in this folder (context-menus.html). */
  onNew(kind: "file" | "folder"): void;
  /** `restoreFocus` is true when the person is still in the tree (Esc, or an action done here). */
  onClose(restoreFocus: boolean): void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  // Once, when the menu opens: focus the first item, and close on a press anywhere outside.
  useEffect(() => {
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const away = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) close.current(false);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const target =
      event.key === "ArrowDown"
        ? items[(index + 1) % items.length]
        : event.key === "ArrowUp"
          ? items[(index - 1 + items.length) % items.length]
          : event.key === "Home"
            ? items[0]
            : event.key === "End"
              ? items[items.length - 1]
              : undefined;
    if (target) {
      event.preventDefault();
      target.focus();
    } else if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      onClose(true);
    }
  };

  return (
    // The keys are handled on the menu, where they bubble up from the focused item.
    <div
      ref={menu}
      className="menu folder-menu"
      role="menu"
      aria-label={`Actions for ${entry.name}/`}
      style={{
        left: Math.max(0, Math.min(x, window.innerWidth - WIDTH)),
        top: Math.max(0, Math.min(y, window.innerHeight - HEIGHT)),
      }}
      onKeyDown={onKeyDown}
    >
      <button className="menu-item" type="button" role="menuitem" tabIndex={-1} onClick={onImport}>
        <Icon name="arrow-right" />
        Import PDFs into library…
      </button>
      <button className="menu-item" type="button" role="menuitem" tabIndex={-1} onClick={onCopy}>
        <Icon name="copy" />
        Copy path
      </button>
      <hr className="menu-sep" />
      <button
        className="menu-item"
        type="button"
        role="menuitem"
        tabIndex={-1}
        onClick={() => onNew("file")}
      >
        New file…
      </button>
      <button
        className="menu-item"
        type="button"
        role="menuitem"
        tabIndex={-1}
        onClick={() => onNew("folder")}
      >
        New folder…
      </button>
    </div>
  );
}
