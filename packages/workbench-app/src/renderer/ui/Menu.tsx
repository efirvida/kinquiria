import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";

/** One row of a menu; `"-"` is a separator. */
export type MenuRow =
  | "-"
  | {
      readonly label: string;
      readonly icon?: IconName;
      /** The keys that do the same, at the end of the row. */
      readonly keys?: string;
      /** A word or a count at the end of the row. */
      readonly hint?: string;
      readonly run?: () => void;
      /** Why the row cannot act here (the browser build has no file manager to open). */
      readonly reason?: string;
      /** The rows of its submenu: one level, no more. */
      readonly sub?: readonly MenuRow[];
      /** A row that is on or off. */
      readonly checked?: boolean;
      /** Of `checked` rows: one of a group. */
      readonly radio?: boolean;
      /** Of `radio` rows: the colour it chooses, a dot before its name; the one in use has the tick at the end. */
      readonly dot?: string;
      /** Of `checked` rows: it is drawn as a box, and the menu stays open when it is pressed. */
      readonly stays?: boolean;
      /** The row goes to another page. */
      readonly href?: string;
      /** The agent's: its icon takes the agent's colour. */
      readonly agent?: boolean;
      readonly danger?: boolean;
      /** The answer the menu was opened for, before the rest (what to write in place of a mistake). */
      readonly strong?: boolean;
    };
type Item = Exclude<MenuRow, "-">;

export interface MenuPlace {
  readonly x: number;
  readonly y: number;
  /** The button the menu hangs from; without it the menu opens where the pointer was. */
  readonly anchor?: DOMRect;
  /** The same button: pressing it again closes the menu by its own click. */
  readonly opener?: HTMLElement;
}

const PAD = 6;

/** Puts the menu inside the window: under (or over) its button, or at the pointer. */
function place(menu: HTMLElement, { x, y, anchor }: MenuPlace) {
  const { offsetWidth: width, offsetHeight: height } = menu;
  let left = x;
  let top = y;
  if (anchor !== undefined) {
    left = anchor.left + width > window.innerWidth - PAD ? anchor.right - width : anchor.left;
    top = anchor.top > window.innerHeight / 2 ? anchor.top - height - 4 : anchor.bottom + 4;
  } else {
    if (left + width > window.innerWidth - PAD) left = x - width;
    if (top + height > window.innerHeight - PAD) top = y - height;
  }
  menu.style.left = `${Math.max(PAD, Math.min(left, window.innerWidth - width - PAD))}px`;
  menu.style.top = `${Math.max(PAD, Math.min(top, window.innerHeight - height - PAD))}px`;
}

const rowsOf = (menu: Element | null): HTMLElement[] =>
  menu === null
    ? []
    : [
        ...menu.querySelectorAll<HTMLElement>(
          ":scope > .menu-item, :scope > .fx-host > .menu-item",
        ),
      ];

function Row({
  row,
  open,
  onOpen,
  onRun,
}: {
  row: Item;
  /** Its submenu is the one shown. */
  open?: boolean;
  onOpen?(): void;
  onRun(row: Item): void;
}) {
  const dead = row.run === undefined && row.sub === undefined && row.href === undefined;
  // What a row that stays changed since the menu opened.
  const [turned, setTurned] = useState(false);
  const checked = turned ? row.checked === false : row.checked;
  const shape = (
    <>
      {row.dot !== undefined ? (
        <span
          className="rd-dot"
          style={
            {
              "--sw": `var(--hl-${row.dot})`,
              "--sw-rule": `var(--hl-${row.dot}-rule)`,
            } as CSSProperties
          }
        />
      ) : row.stays ? (
        <span className="box">
          <Icon name="check" />
        </span>
      ) : (
        row.checked !== undefined && (
          <span className="fx-tick">{row.checked && <Icon name="check" />}</span>
        )
      )}
      {row.icon && <Icon name={row.icon} className={row.agent ? "ico-agent" : ""} />}
      <span className="grow">{row.strong ? <b>{row.label}</b> : row.label}</span>
      {row.hint !== undefined && <span className="hint">{row.hint}</span>}
      {row.keys !== undefined && <span className="hint">{row.keys}</span>}
      {row.dot !== undefined && row.checked && <Icon name="check" className="fx-sub" />}
      {row.sub && <Icon name="chevron-right" size="sm" className="fx-sub" />}
    </>
  );
  if (row.href !== undefined)
    return (
      <a
        className="menu-item"
        role="menuitem"
        tabIndex={-1}
        href={row.href}
        onPointerEnter={onOpen}
        onClick={() => onRun(row)}
      >
        {shape}
      </a>
    );
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role is one that has a checked state whenever the attribute is there
    <button
      className={`menu-item${row.danger ? " is-danger" : ""}`}
      type="button"
      role={
        row.radio ? "menuitemradio" : row.checked !== undefined ? "menuitemcheckbox" : "menuitem"
      }
      tabIndex={-1}
      aria-checked={checked}
      aria-haspopup={row.sub ? "menu" : undefined}
      aria-expanded={row.sub ? open === true : undefined}
      aria-disabled={dead || undefined}
      title={dead ? row.reason : undefined}
      onPointerEnter={onOpen}
      onClick={() => {
        if (row.stays) setTurned((now) => !now);
        onRun(row);
      }}
    >
      {shape}
    </button>
  );
}

/** Rows cannot move, so their place is their key; two separators have no other name. */
const keyed = (rows: readonly MenuRow[]) =>
  rows.map((row, at) => ({ row, key: row === "-" ? `separator ${at}` : row.label }));

/**
 * The menu of the application (files-shell.js): of a button and of a right click, at most eight rows and one level of
 * submenu. What the rows do is the caller's; the keys (arrows, Home, End, Right and Left for a submenu, Escape), the place
 * and the closing on an outside press are here.
 */
export function Menu({
  label,
  rows,
  at,
  onClose,
}: {
  label: string;
  rows: readonly MenuRow[];
  at: MenuPlace;
  /** `refocus`: the focus goes back to what opened the menu. */
  onClose(refocus: boolean): void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<string>();
  const close = useRef(onClose);
  close.current = onClose;
  const placed = useRef(at);

  useLayoutEffect(() => {
    if (menu.current) place(menu.current, placed.current);
    rowsOf(menu.current)[0]?.focus({ preventScroll: true });
  }, []);
  // A submenu that would leave the window opens to the other side, or upwards.
  useLayoutEffect(() => {
    const sub = menu.current?.querySelector<HTMLElement>(".is-sub");
    if (open === undefined || !sub) return;
    const box = sub.getBoundingClientRect();
    sub.classList.toggle("is-left", box.right > window.innerWidth - PAD);
    sub.classList.toggle("is-high", box.bottom > window.innerHeight - PAD);
  }, [open]);
  useEffect(() => {
    const away = (event: PointerEvent) => {
      const on = event.target as Node;
      if (!menu.current?.contains(on) && !placed.current.opener?.contains(on)) close.current(false);
    };
    const gone = () => close.current(false);
    document.addEventListener("pointerdown", away, true);
    window.addEventListener("blur", gone);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      window.removeEventListener("blur", gone);
      window.removeEventListener("resize", gone);
    };
  }, []);

  const enter = (label: string) => {
    setOpen(label);
    // The submenu is drawn by then.
    requestAnimationFrame(() =>
      rowsOf(menu.current?.querySelector(".is-sub") ?? null)[0]?.focus({ preventScroll: true }),
    );
  };
  const leave = () => {
    const owner = menu.current?.querySelector<HTMLElement>('.menu-item[aria-expanded="true"]');
    setOpen(undefined);
    owner?.focus({ preventScroll: true });
  };
  const run = (row: Item) => {
    if (row.sub) return enter(row.label);
    if (row.stays) return row.run?.();
    if (row.run === undefined && row.href === undefined) return;
    onClose(true);
    row.run?.();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const focused = document.activeElement as HTMLElement | null;
    const list = focused?.closest(".menu") ?? menu.current;
    const inside = list?.classList.contains("is-sub") === true;
    const items = rowsOf(list);
    const index = focused === null ? -1 : items.indexOf(focused);
    const to =
      event.key === "ArrowDown"
        ? (index + 1) % items.length
        : event.key === "ArrowUp"
          ? (index <= 0 ? items.length : index) - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? items.length - 1
              : undefined;
    if (to !== undefined) items[to]?.focus({ preventScroll: true });
    else if (event.key === "ArrowRight" && focused?.getAttribute("aria-haspopup") === "menu")
      focused.click();
    else if (event.key === "ArrowLeft" && inside) leave();
    else if (event.key === "Escape") inside ? leave() : onClose(true);
    else if (event.key === "Tab") onClose(true);
    else if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    event.stopPropagation();
  };

  return createPortal(
    <div
      ref={menu}
      className="menu fx-menu"
      role="menu"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {keyed(rows).map(({ row, key }) =>
        row === "-" ? (
          // biome-ignore lint/a11y/useSemanticElements: the mockup draws the separator as a div
          <div className="menu-sep" role="separator" key={key} />
        ) : row.sub ? (
          <div className="fx-host" role="none" key={key}>
            <Row row={row} open={open === key} onOpen={() => setOpen(key)} onRun={run} />
            {open === key && (
              <div className="menu fx-menu is-sub" role="menu" aria-label={row.label}>
                {keyed(row.sub).map((child) =>
                  child.row === "-" ? (
                    // biome-ignore lint/a11y/useSemanticElements: the mockup draws the separator as a div
                    <div className="menu-sep" role="separator" key={child.key} />
                  ) : (
                    <Row row={child.row} key={child.key} onRun={run} />
                  ),
                )}
              </div>
            )}
          </div>
        ) : (
          <Row row={row} key={key} onOpen={() => setOpen(undefined)} onRun={run} />
        ),
      )}
    </div>,
    document.body,
  );
}

/** A button that opens a menu under itself, and closes it when pressed again. */
export function MenuButton({
  label,
  rows,
  className,
  title,
  name,
  id,
  children,
}: {
  id?: string;
  /** The name of the menu. */
  label: string;
  rows(): readonly MenuRow[];
  className: string;
  title?: string;
  /** The name of the button, when its content does not say it. */
  name?: string;
  children: ReactNode;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<{ rows: readonly MenuRow[]; at: MenuPlace }>();
  return (
    <>
      <button
        ref={button}
        className={className}
        type="button"
        id={id}
        aria-label={name}
        title={title}
        aria-haspopup="menu"
        aria-expanded={open !== undefined}
        onClick={(event) => {
          if (open !== undefined) return setOpen(undefined);
          const opener = event.currentTarget;
          const anchor = opener.getBoundingClientRect();
          setOpen({ rows: rows(), at: { x: anchor.left, y: anchor.bottom, anchor, opener } });
        }}
      >
        {children}
      </button>
      {open && (
        <Menu
          label={label}
          rows={open.rows}
          at={open.at}
          onClose={(refocus) => {
            setOpen(undefined);
            if (refocus) button.current?.focus();
          }}
        />
      )}
    </>
  );
}
