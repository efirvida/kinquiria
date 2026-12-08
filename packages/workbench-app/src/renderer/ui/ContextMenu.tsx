import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "./Icon";

export interface MenuItem {
  readonly label: string;
  readonly hint?: string;
  /** Absent: the row is drawn and cannot act yet, and `reason` says why. */
  readonly run?: () => void;
  readonly reason?: string;
  /** The icon in the icon column; the sparkle is the agent's (`.ico-agent`). */
  readonly icon?: IconName;
  /** Drawn as a submenu opener though it has no rows yet (its rows are not built): arrow and `aria-haspopup` stay. */
  readonly popup?: boolean;
  /** A separator goes before this row. */
  readonly before?: boolean;
  /** The row opens a submenu of these (the mockup's Ask the agent: Explain, Check against claim). */
  readonly children?: readonly MenuItem[];
  /** The submenu opens upwards (`.cm-host.is-up`), as the mockup draws it where the menu is near the bottom of its card. */
  readonly up?: boolean;
  /** What the row does, in code, beside the label (`\textbf{…}`). */
  readonly code?: string;
  /** The first, bold row of a menu: the suggestion a finding offers. */
  readonly lead?: boolean;
  /** The row is a line of the menu's own words (`.menu-note`), not an item. */
  readonly note?: boolean;
}

const WIDTH = 240;

/**
 * The context menu of context-menus.html, as data: a list of items (label, hint, icon, code, submenu, separator, note, an
 * unavailable state with its reason). Where it opens and what its items do belong to the caller; the markup, the keys
 * (arrows, Home, End, Right and Left for submenus, Escape) and the closing on an outside press are here, once.
 */
export function ContextMenu({
  label,
  x,
  y,
  items,
  onClose,
  footer,
  icons = true,
}: {
  label: string;
  /** The menu reserves the icon column (`has-icons`): the mockup's menus that carry an icon item do, the others do not. */
  icons?: boolean;
  x: number;
  y: number;
  items: readonly MenuItem[];
  onClose(restoreFocus: boolean): void;
  footer?: ReactNode;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<string>();
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const away = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) close.current(false);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, []);
  const onKeyDown = (event: KeyboardEvent) => {
    const inSub = (document.activeElement as HTMLElement | null)?.closest(".cm-submenu");
    const items = [
      ...((inSub ?? menu.current)?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []),
    ].filter((item) => inSub !== null || item.closest(".cm-submenu") === null);
    const index = items.indexOf(document.activeElement as HTMLElement);
    const active = document.activeElement as HTMLElement | null;
    if (event.key === "ArrowRight" && active?.getAttribute("aria-haspopup") === "menu") {
      event.preventDefault();
      setOpen(active.dataset.row);
      requestAnimationFrame(() =>
        active.parentElement?.querySelector<HTMLElement>('.cm-submenu [role="menuitem"]')?.focus(),
      );
      return;
    }
    if (event.key === "ArrowLeft" && active?.closest(".cm-submenu")) {
      event.preventDefault();
      const owner = active
        .closest(".cm-host")
        ?.querySelector<HTMLElement>(':scope > [role="menuitem"]');
      setOpen(undefined);
      owner?.focus();
      return;
    }
    const target =
      event.key === "ArrowDown"
        ? items[(index + 1) % items.length]
        : event.key === "ArrowUp"
          ? items[(index - 1 + items.length) % items.length]
          : event.key === "Home"
            ? items[0]
            : event.key === "End"
              ? items.at(-1)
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
    // The keys are handled on the menu, where they bubble up from the focused row.
    <div
      ref={menu}
      className={`menu cm-menu${icons ? " has-icons" : ""} ctx-menu`}
      role="menu"
      aria-label={label}
      style={{
        left: Math.max(0, Math.min(x, window.innerWidth - WIDTH)),
        top: Math.max(0, Math.min(y, window.innerHeight - items.length * 30 - 24)),
      }}
      onKeyDown={onKeyDown}
    >
      {items.map((row) => (
        <div key={row.label} style={{ display: "contents" }}>
          {row.before === true && <hr className="menu-sep" />}
          {row.note === true ? (
            <p className="menu-note">{row.label}</p>
          ) : (
            <div
              className={
                row.children === undefined ? undefined : `cm-host${row.up ? " is-up" : ""}`
              }
              style={row.children === undefined ? { display: "contents" } : undefined}
            >
              <button
                className={`menu-item${row.icon !== undefined ? " has-ico" : ""}${row.lead === true ? " is-lead" : ""}`}
                type="button"
                role="menuitem"
                tabIndex={-1}
                data-row={row.label}
                aria-disabled={(row.run === undefined && row.children === undefined) || undefined}
                title={
                  row.run === undefined && row.children === undefined
                    ? `${row.label.replace(/…$/, "")}: not yet available${row.reason === undefined ? "" : ` — ${row.reason}`}`
                    : undefined
                }
                aria-haspopup={
                  row.children !== undefined || row.popup === true ? "menu" : undefined
                }
                aria-expanded={row.children === undefined ? undefined : open === row.label}
                onClick={() => {
                  if (row.children !== undefined) {
                    setOpen(open === row.label ? undefined : row.label);
                    return;
                  }
                  if (row.run === undefined) return;
                  row.run();
                  onClose(true);
                }}
                onPointerEnter={() => {
                  if (row.children !== undefined) setOpen(row.label);
                  else setOpen(undefined);
                }}
              >
                {row.icon !== undefined && (
                  <Icon name={row.icon} className={row.icon === "sparkle" ? "ico-agent" : ""} />
                )}
                {row.label}
                {row.code !== undefined && (
                  <>
                    {" "}
                    <code>{row.code}</code>
                  </>
                )}
                {row.hint !== undefined && <span className="hint">{row.hint}</span>}
                {(row.popup === true || row.children !== undefined) && (
                  <Icon name="chevron-right" className="sub-arrow" />
                )}
              </button>
              {row.children !== undefined && open === row.label && (
                <div className="menu cm-submenu" role="menu" aria-label={row.label}>
                  {row.children.map((child) => (
                    <div key={child.label} style={{ display: "contents" }}>
                      {child.before === true && <hr className="menu-sep" />}
                      <button
                        className="menu-item"
                        type="button"
                        role="menuitem"
                        tabIndex={-1}
                        aria-disabled={child.run === undefined || undefined}
                        title={
                          child.run === undefined
                            ? `${child.label.replace(/…$/, "")}: not yet available${child.reason === undefined ? "" : ` — ${child.reason}`}`
                            : undefined
                        }
                        onClick={() => {
                          if (child.run === undefined) return;
                          child.run();
                          onClose(true);
                        }}
                      >
                        {child.label}
                        {child.code !== undefined && (
                          <>
                            {" "}
                            <code>{child.code}</code>
                          </>
                        )}
                        {child.hint !== undefined && <span className="hint">{child.hint}</span>}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ))}
      {footer}
    </div>
  );
}
