import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";

export interface MenuItem {
  readonly label: string;
  readonly hint?: string;
  /** A word of the row after its label, before the hint ("Read-only"). */
  readonly meta?: string;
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
  /** The row is a choice that is on or off; it stays open when it is pressed, so several can be changed. */
  readonly checked?: boolean;
  /** What the line of the menu's own words draws, when it is more than its `label` (a name in bold). */
  readonly body?: ReactNode;
  /** The key that does the same (`<kbd>`), in the menus of the Analysis place. */
  readonly kbd?: string;
  /** One of a set (`radio`), or on and off by itself (`check`); `on` says which it is now. */
  readonly mark?: "radio" | "check";
  readonly on?: boolean;
  /** The row takes the person to another page. */
  readonly href?: string;
  /** Why the row cannot act now, in words: it is drawn disabled, with this as its title. */
  readonly blocked?: string;
}

const WIDTH = 240;
const ROW = '[role^="menuitem"]';
const EDGE = 6;
/** The rows of one menu, without those of a submenu inside it. */
const rowsIn = (menu: Element | null | undefined): HTMLElement[] =>
  menu === null || menu === undefined
    ? []
    : [...menu.querySelectorAll<HTMLElement>(ROW)].filter(
        (row) => row.closest('[role="menu"]') === menu,
      );

const choice = (row: MenuItem) =>
  row.checked !== undefined
    ? { role: "menuitemcheckbox", "aria-checked": row.checked }
    : row.mark === "radio"
      ? { role: "menuitemradio", "aria-checked": row.on === true }
      : { role: "menuitem" };

function RowIcon({ row }: { row: MenuItem }) {
  if (row.checked !== undefined)
    return (
      <span className="box" aria-hidden="true">
        <Icon name="check" />
      </span>
    );
  if (row.icon === undefined) return null;
  return <Icon name={row.icon} className={row.icon === "sparkle" ? "ico-agent" : ""} />;
}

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
  look = "context",
  anchor,
  align = "start",
}: {
  label: string;
  /** `plain` is mockup.css's `.menu` as it is: as wide as its words, with no icon column. `actions` is the menu of analysis.css (`.an-menu`): keys as `<kbd>`, marks, and submenus beside the menu. */
  look?: "context" | "plain" | "actions";
  /**
   * The button the menu hangs from, instead of the point: it opens under it, and above it where there is no room. In the
   * `actions` look `align` says which of its edges they share.
   */
  anchor?: HTMLElement | null;
  align?: "start" | "end";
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
  // Placed once it is measured (menu.js, library-ui.js).
  useLayoutEffect(() => {
    const card = menu.current;
    if (look === "actions" || !card || !anchor) return;
    // A button that is the end of a row (`data-menu-row`: "New session" and its caret) opens a menu as wide as the row.
    const row = anchor.closest<HTMLElement>("[data-menu-row]");
    const at = (row ?? anchor).getBoundingClientRect();
    if (row !== null) card.style.minWidth = `${at.width}px`;
    const { offsetWidth: width, offsetHeight: height } = card;
    const right = at.right - width;
    const left = right < at.left && at.left < window.innerWidth / 2 ? at.left : right;
    const under = at.bottom + (row === null ? 4 : 6);
    const top = under + height > window.innerHeight - 6 ? at.top - height - 4 : under;
    card.style.left = `${Math.max(6, Math.min(left, window.innerWidth - width - 6))}px`;
    card.style.top = `${Math.max(6, top)}px`;
  }, [look, anchor]);
  // A submenu that would leave the window opens on the other side of its row.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `open` names the submenu that has just been drawn
  useLayoutEffect(() => {
    const card = menu.current?.querySelector<HTMLElement>(".cm-submenu");
    if (!card) return;
    const at = card.getBoundingClientRect();
    if (at.right > window.innerWidth - 6) card.classList.add("is-left");
    if (at.bottom > window.innerHeight - 6)
      card.style.top = `${window.innerHeight - 11 - at.bottom}px`;
  }, [open]);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    rowsIn(menu.current)[0]?.focus({ preventScroll: true });
    // The button that opened the menu closes it by itself: its press must not close it first and then open it again.
    const away = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && anchor?.contains(target) !== true)
        close.current(false);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [anchor]);
  // The menu is as large as its rows, so where it fits is known only once it is drawn.
  const [spot, setSpot] = useState<{ left: number; top: number }>();
  useLayoutEffect(() => {
    if (look !== "actions" || menu.current === null) return;
    const { offsetWidth: w, offsetHeight: h } = menu.current;
    const under = anchor?.getBoundingClientRect();
    const right = under !== undefined && (align === "end" || under.left + w > innerWidth - EDGE);
    const left =
      under === undefined
        ? x + w > innerWidth - EDGE
          ? x - w
          : x
        : right
          ? under.right - w
          : under.left;
    const top = under === undefined ? (y + h > innerHeight - EDGE ? y - h : y) : under.bottom + 4;
    setSpot({
      left: Math.max(EDGE, Math.min(left, innerWidth - w - EDGE)),
      top: Math.max(EDGE, Math.min(top, innerHeight - h - EDGE)),
    });
  }, [look, anchor, align, x, y]);
  const onKeyDown = (event: KeyboardEvent) => {
    const active = document.activeElement as HTMLElement | null;
    const here = active?.closest('[role="menu"]') ?? menu.current;
    const items = rowsIn(here);
    const index = items.indexOf(active as HTMLElement);
    if (event.key === "ArrowRight" && active?.getAttribute("aria-haspopup") === "menu") {
      event.preventDefault();
      setOpen(active.dataset.row);
      requestAnimationFrame(() =>
        rowsIn(active.nextElementSibling)[0]?.focus({ preventScroll: true }),
      );
      return;
    }
    const inSub = here !== menu.current;
    if (inSub && (event.key === "ArrowLeft" || (look === "actions" && event.key === "Escape"))) {
      event.preventDefault();
      event.stopPropagation();
      const owner = here?.previousElementSibling as HTMLElement | null | undefined;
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
      event.stopPropagation();
      onClose(true);
    }
  };
  if (look === "actions")
    // At the end of the page: a menu belongs to no region, and no region cuts it.
    return createPortal(
      // The keys are handled on the menu, where they bubble up from the focused row.
      <div
        ref={menu}
        className="menu an-menu"
        role="menu"
        aria-label={label}
        style={spot ?? { left: 0, top: 0 }}
        onKeyDown={onKeyDown}
      >
        {items.map((row) => (
          <ActionRow
            key={row.label}
            row={row}
            open={open === row.label}
            onOpen={setOpen}
            onDone={() => onClose(true)}
          />
        ))}
      </div>,
      document.body,
    );
  return (
    // The keys are handled on the menu, where they bubble up from the focused row.
    <div
      ref={menu}
      className={
        look === "plain"
          ? "menu ctx-menu is-plain"
          : `menu cm-menu${icons ? " has-icons" : ""} ctx-menu`
      }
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
                className={`menu-item${row.icon !== undefined || row.checked !== undefined ? " has-ico" : ""}${row.lead === true ? " is-lead" : ""}`}
                type="button"
                {...choice(row)}
                tabIndex={-1}
                data-row={row.label}
                aria-disabled={
                  row.blocked !== undefined ||
                  (row.run === undefined && row.children === undefined) ||
                  undefined
                }
                title={
                  row.blocked !== undefined
                    ? row.blocked
                    : row.run === undefined && row.children === undefined
                      ? `${row.label.replace(/…$/, "")}: not yet available${row.reason === undefined ? "" : ` — ${row.reason}`}`
                      : undefined
                }
                aria-haspopup={
                  row.children !== undefined || row.popup === true ? "menu" : undefined
                }
                aria-expanded={row.children === undefined ? undefined : open === row.label}
                onClick={() => {
                  if (row.children !== undefined) {
                    // The pointer that comes to press it has opened it already: pressing never closes it.
                    setOpen(row.label);
                    return;
                  }
                  if (row.run === undefined || row.blocked !== undefined) return;
                  // The menu gives the focus back first: a dialog the row opens returns it to the button.
                  if (row.checked === undefined) onClose(true);
                  row.run();
                }}
                onPointerEnter={() => {
                  if (row.children !== undefined) setOpen(row.label);
                  else setOpen(undefined);
                }}
              >
                <RowIcon row={row} />
                {row.label}
                {row.meta !== undefined && <span className="meta">{row.meta}</span>}
                {row.mark === "radio" && row.icon === undefined && (
                  <span className="check">
                    <Icon name="check" />
                  </span>
                )}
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
                <div
                  className={`menu cm-submenu${row.children.some((child) => child.icon !== undefined) ? " has-icons" : ""}`}
                  role="menu"
                  aria-label={row.label}
                >
                  {row.children.map((child) => (
                    <div key={child.label} style={{ display: "contents" }}>
                      {child.before === true && <hr className="menu-sep" />}
                      {child.note === true ? (
                        <p className="menu-note">{child.label}</p>
                      ) : (
                        <button
                          className={`menu-item${child.icon !== undefined || child.checked !== undefined ? " has-ico" : ""}`}
                          type="button"
                          {...choice(child)}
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
                            if (child.checked === undefined) onClose(true);
                          }}
                        >
                          <RowIcon row={child} />
                          {child.label}
                          {child.code !== undefined && (
                            <>
                              {" "}
                              <code>{child.code}</code>
                            </>
                          )}
                          {child.hint !== undefined && <span className="hint">{child.hint}</span>}
                        </button>
                      )}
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

/** One row of the Analysis menus: its icon or mark, its words, its key and the submenu it opens. */
function ActionRow({
  row,
  open,
  onOpen,
  onDone,
}: {
  row: MenuItem;
  open: boolean;
  onOpen(label: string | undefined): void;
  onDone(): void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const separator = row.before === true && <hr className="menu-sep" />;
  if (row.note === true)
    return (
      <>
        {separator}
        <div className="menu-note" role="presentation">
          {row.body ?? row.label}
        </div>
      </>
    );
  const shape = (
    <>
      {row.mark === "check" ? (
        <span className="box">
          <Icon name="check" />
        </span>
      ) : row.mark === "radio" ? (
        <Icon name="check" className={row.on === true ? "" : "an-off"} />
      ) : row.icon !== undefined ? (
        <Icon name={row.icon} className={row.icon === "sparkle" ? "ico-agent" : ""} />
      ) : (
        <span className="an-gap" />
      )}
      <span className="grow">{row.label}</span>
      {row.hint !== undefined && <span className="hint">{row.hint}</span>}
      {row.kbd !== undefined && <kbd>{row.kbd}</kbd>}
      {row.children !== undefined && <Icon name="chevron-right" size="sm" />}
    </>
  );
  if (row.href !== undefined && row.blocked === undefined)
    return (
      <>
        {separator}
        <a
          className="menu-item"
          role="menuitem"
          tabIndex={-1}
          href={row.href}
          onClick={() => {
            row.run?.();
            onDone();
          }}
          onPointerEnter={() => onOpen(undefined)}
        >
          {shape}
        </a>
      </>
    );
  const role =
    row.mark === "check" ? "menuitemcheckbox" : row.mark === "radio" ? "menuitemradio" : "menuitem";
  return (
    <>
      {separator}
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role of a marked row takes aria-checked */}
      <button
        ref={button}
        className="menu-item"
        type="button"
        role={role}
        tabIndex={-1}
        data-row={row.label}
        aria-checked={row.mark === undefined ? undefined : row.on === true}
        aria-disabled={row.blocked !== undefined || undefined}
        title={row.blocked}
        aria-haspopup={row.children === undefined ? undefined : "menu"}
        aria-expanded={row.children === undefined ? undefined : open}
        onClick={() => {
          if (row.blocked !== undefined) return;
          if (row.children !== undefined) {
            // The pointer that comes to press it has opened it already: pressing never closes it.
            onOpen(row.label);
            return;
          }
          // The menu gives the focus back first, so that what the row does can take it somewhere else.
          onDone();
          row.run?.();
        }}
        onPointerEnter={() => onOpen(row.children === undefined ? undefined : row.label)}
      >
        {shape}
      </button>
      {row.children !== undefined && open && (
        <Beside owner={button} label={row.label}>
          {row.children.map((child) => (
            <ActionRow
              key={child.label}
              row={child}
              open={false}
              onOpen={() => undefined}
              onDone={onDone}
            />
          ))}
        </Beside>
      )}
    </>
  );
}

/** A submenu at the right of its row, or at its left when there is no room. */
function Beside({
  owner,
  label,
  children,
}: {
  owner: { readonly current: HTMLElement | null };
  label: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    const row = owner.current?.getBoundingClientRect();
    if (row === undefined || box.current === null) return;
    const { offsetWidth: w, offsetHeight: h } = box.current;
    const right = row.right + 4;
    setSpot({
      left: Math.max(EDGE, right + w > innerWidth - EDGE ? row.left - w + 4 : right),
      top: Math.max(EDGE, Math.min(row.top - 5, innerHeight - h - EDGE)),
    });
  }, [owner]);
  return (
    <div ref={box} className="menu an-menu" role="menu" aria-label={label} style={spot}>
      {children}
    </div>
  );
}

/** A button that opens a menu of actions under itself, and closes it when it is pressed again. */
export function MenuButton({
  menu,
  items,
  align = "start",
  className,
  label,
  title,
  children,
}: {
  /** The menu's name. */
  menu: string;
  items(): readonly MenuItem[];
  align?: "start" | "end";
  className: string;
  /** The button's name, when it shows only an icon. */
  label?: string;
  title?: string;
  children: ReactNode;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        ref={button}
        className={className}
        type="button"
        aria-label={label}
        title={title}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {children}
      </button>
      {open && (
        <ContextMenu
          look="actions"
          label={menu}
          anchor={button.current}
          align={align}
          x={0}
          y={0}
          items={items()}
          onClose={(restore) => {
            setOpen(false);
            if (restore) button.current?.focus();
          }}
        />
      )}
    </>
  );
}
