import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";

export interface MenuRow {
  readonly label: string;
  readonly hint?: string;
  /** Absent: the row is drawn and cannot act yet, and `reason` says why. */
  readonly run?: () => void;
  readonly reason?: string;
  readonly agent?: boolean;
  /** A separator goes before this row. */
  readonly before?: boolean;
  /** The row opens a submenu of these (the mockup's Ask the agent: Explain, Check against claim). */
  readonly children?: readonly MenuRow[];
}

const WIDTH = 240;

/** The reader's context menus (context-menus.html: "PDF reader — on a selection" and "Note"). */
export function ReaderMenu({
  label,
  x,
  y,
  rows,
  onClose,
  footer,
}: {
  label: string;
  x: number;
  y: number;
  rows: readonly MenuRow[];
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
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: a menu answers the arrow keys
    <div
      ref={menu}
      className="menu has-icons rd-menu"
      role="menu"
      aria-label={label}
      style={{
        left: Math.max(0, Math.min(x, window.innerWidth - WIDTH)),
        top: Math.max(0, Math.min(y, window.innerHeight - rows.length * 30 - 24)),
      }}
      onKeyDown={onKeyDown}
    >
      {rows.map((row) => (
        <div key={row.label} style={{ display: "contents" }}>
          {row.before === true && <hr className="menu-sep" role="separator" />}
          <div
            className={row.children === undefined ? undefined : "cm-host"}
            style={row.children === undefined ? { display: "contents" } : undefined}
          >
            <button
              className={`menu-item${row.agent === true ? " has-ico" : ""}`}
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
              aria-haspopup={row.children !== undefined || row.agent === true ? "menu" : undefined}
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
              {row.agent === true && <Icon name="sparkle" className="ico-agent" />}
              {row.label}
              {row.hint !== undefined && <span className="hint">{row.hint}</span>}
              {row.agent === true && <Icon name="chevron-right" className="sub-arrow" />}
            </button>
            {row.children !== undefined && open === row.label && (
              <div className="menu cm-submenu is-up" role="menu" aria-label={row.label}>
                {row.children.map((child) => (
                  <button
                    key={child.label}
                    className="menu-item"
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    aria-disabled={child.run === undefined || undefined}
                    title={
                      child.run === undefined
                        ? `${child.label}: not yet available${child.reason === undefined ? "" : ` — ${child.reason}`}`
                        : undefined
                    }
                    onClick={() => {
                      if (child.run === undefined) return;
                      child.run();
                      onClose(true);
                    }}
                  >
                    {child.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}
      {footer}
    </div>
  );
}
