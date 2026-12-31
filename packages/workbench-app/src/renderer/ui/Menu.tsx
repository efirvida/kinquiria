import {
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useAgentModel } from "./AgentModel";
import { rowsWith } from "./agent-model";
import { Icon, type IconName } from "./Icon";
import { useAim } from "./menu-aim";
import { useMenuCommands } from "./menu-commands";
import { keysSaid } from "./own-keys";

/** A row that does something, or that says why it cannot. */
export interface MenuAction {
  readonly label: string;
  /** The sparkle is the agent's: it takes the agent's colour. */
  readonly icon?: IconName;
  /** It needs the agent: with no model the row is not drawn, and with one that cannot be used it says why (ADR-0075). */
  readonly agent?: boolean;
  /** A word of the row beside its label ("Read-only"). */
  readonly meta?: string;
  /** A word or a count at the end of the row. */
  readonly hint?: string;
  /** The keys that do the same, at the end of the row. */
  readonly keys?: string;
  readonly run?: () => void;
  /** Why the row cannot act now, in words: it is drawn disabled, with this as its title. */
  readonly reason?: string | undefined;
  /** The rows of its submenu: one level, no more. */
  readonly sub?: readonly MenuRow[];
  /** A row that is on or off. */
  readonly checked?: boolean;
  /** Of `checked` rows: one of a group. Its tick is before the name; with `"end"`, at the end of the row, or its icon says it. */
  readonly radio?: boolean | "end";
  /** Of `radio` rows: the colour it chooses, a dot before its name; its tick is at the end. */
  readonly dot?: string;
  /** Of `checked` rows: it is drawn as a box, and the menu stays open when it is pressed. */
  readonly stays?: boolean;
  /** The row goes to another page. */
  readonly href?: string;
  readonly danger?: boolean;
  /** The answer the menu was opened for, before the rest (what to write in place of a mistake). */
  readonly strong?: boolean;
}

/** One row of a menu: `"-"` is a separator, and `note` a line of the menu's own words. */
export type MenuRow = "-" | { readonly note: ReactNode } | MenuAction;
/** A function is read each time the menu is drawn, so an open menu says what is true now. */
export type MenuRows = readonly MenuRow[] | (() => readonly MenuRow[]);

export interface MenuPoint {
  readonly x: number;
  readonly y: number;
}
/**
 * Where the menu opens: at the pointer, or under the button it hangs from. In the right half of the window it shares the end edge
 * of its button, unless `align` keeps it at the start.
 */
export type MenuPlace = MenuPoint | { readonly opener: HTMLElement; readonly align?: "start" };

/** The menus of a script, a notebook and an environment (analysis-place.js) keep a column for the icons, and their keys are `<kbd>`. */
type MenuLook = "analysis";

const PAD = 6;

/** Puts the menu inside the window: under (or over) its button, or at the pointer. */
function place(menu: HTMLElement, at: MenuPlace) {
  let left: number;
  let top: number;
  if ("opener" in at) {
    // A button that is the end of a row (`data-menu-row`: "New session" and its caret) opens a menu as wide as the row.
    const row = at.opener.closest<HTMLElement>("[data-menu-row]");
    const box = (row ?? at.opener).getBoundingClientRect();
    if (row !== null) menu.style.minWidth = `${box.width}px`;
    const under = box.bottom + (row === null ? 4 : 6);
    const start =
      box.left < window.innerWidth / 2 ||
      (at.align === "start" && box.left + menu.offsetWidth <= window.innerWidth - PAD);
    left = start ? box.left : box.right - menu.offsetWidth;
    top =
      under + menu.offsetHeight > window.innerHeight - PAD
        ? box.top - menu.offsetHeight - 4
        : under;
  } else {
    left = at.x + menu.offsetWidth > window.innerWidth - PAD ? at.x - menu.offsetWidth : at.x;
    top = at.y + menu.offsetHeight > window.innerHeight - PAD ? at.y - menu.offsetHeight : at.y;
  }
  menu.style.left = `${Math.max(PAD, Math.min(left, window.innerWidth - menu.offsetWidth - PAD))}px`;
  menu.style.top = `${Math.max(PAD, Math.min(top, window.innerHeight - menu.offsetHeight - PAD))}px`;
}

const rowsOf = (menu: Element | null): HTMLElement[] =>
  menu === null
    ? []
    : [
        ...menu.querySelectorAll<HTMLElement>(
          ":scope > .menu-item, :scope > .fx-host > .menu-item",
        ),
      ];

const isDead = (row: MenuAction) =>
  row.reason !== undefined ||
  (row.run === undefined && row.sub === undefined && row.href === undefined);

/** What a row draws before its name: a colour, a box, a tick, its icon, or the room of one. */
function Lead({ row, look }: { row: MenuAction; look: MenuLook | undefined }) {
  if (row.dot !== undefined)
    return (
      <span
        className="rd-dot"
        style={
          {
            "--sw": `var(--hl-${row.dot})`,
            "--sw-rule": `var(--hl-${row.dot}-rule)`,
          } as CSSProperties
        }
      />
    );
  if (row.checked !== undefined && !row.radio && (row.stays || look === "analysis"))
    return (
      <span className="box">
        <Icon name="check" />
      </span>
    );
  return (
    <>
      {row.checked !== undefined && row.radio !== "end" && (
        <span className="fx-tick">{row.checked && <Icon name="check" />}</span>
      )}
      {row.icon !== undefined ? (
        <Icon name={row.icon} className={row.icon === "sparkle" ? "ico-agent" : ""} />
      ) : (
        look === "analysis" && row.checked === undefined && <span className="an-gap" />
      )}
    </>
  );
}

function Row({
  row,
  look,
  open,
  onOpen,
  onRun,
}: {
  row: MenuAction;
  look: MenuLook | undefined;
  /** Its submenu is the one shown. */
  open?: boolean;
  onOpen?(event: ReactPointerEvent): void;
  onRun(row: MenuAction): void;
}) {
  const dead = isDead(row);
  const shape = (
    <>
      <Lead row={row} look={look} />
      <span className={row.meta === undefined ? "grow" : undefined}>
        {row.strong ? <b>{row.label}</b> : row.label}
      </span>
      {row.meta !== undefined && <span className="meta">{row.meta}</span>}
      {row.hint !== undefined && <span className="hint">{row.hint}</span>}
      {row.keys !== undefined &&
        (look === "analysis" ? (
          <kbd>{keysSaid(row.keys)}</kbd>
        ) : (
          <span className="hint">{keysSaid(row.keys)}</span>
        ))}
      {(row.dot !== undefined || (row.radio === "end" && row.icon === undefined)) && (
        <Icon name="check" className="check" />
      )}
      {row.sub && <Icon name="chevron-right" size="sm" className="fx-sub" />}
    </>
  );
  if (row.href !== undefined && !dead)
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
      aria-checked={row.checked}
      aria-haspopup={row.sub ? "menu" : undefined}
      aria-expanded={row.sub ? open === true : undefined}
      aria-disabled={dead || undefined}
      title={row.reason}
      onPointerEnter={onOpen}
      onClick={() => onRun(row)}
    >
      {shape}
    </button>
  );
}

/** One card of rows; `children` draws a row, which is not the same in a submenu. */
function Rows({
  rows,
  children,
}: {
  rows: readonly MenuRow[];
  children(row: MenuAction): ReactNode;
}) {
  // Rows cannot move, so their place is their key; a separator and a note have no other name.
  return rows.map((row, at) =>
    row === "-" ? (
      // biome-ignore lint/a11y/useSemanticElements lint/suspicious/noArrayIndexKey: the mockup draws the separator as a div
      <div className="menu-sep" role="separator" key={`separator ${at}`} />
    ) : "note" in row ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: see above
      <div className="menu-note" role="presentation" key={`note ${at}`}>
        {row.note}
      </div>
    ) : (
      <Fragment key={row.label}>{children(row)}</Fragment>
    ),
  );
}

/**
 * The menu of the application (files-shell.js): of a button and of a right click, with one level of submenu. What the rows do is
 * the caller's; the keys (arrows, Home, End, Right and Left for a submenu, Escape, Tab), the place and the closing on an outside
 * press are here.
 */
export function Menu({
  label,
  rows,
  at,
  look,
  onClose,
}: {
  label: string;
  rows: MenuRows;
  at: MenuPlace;
  look?: MenuLook | undefined;
  /** `refocus`: the focus goes back to what opened the menu. */
  onClose(refocus: boolean): void;
}) {
  const model = useAgentModel();
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<string>();
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const close = useRef(onClose);
  close.current = onClose;
  const placed = useRef(at);
  const aim = useAim(menu);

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
    // The button closes its menu by its own click: a press on it must not close it first and then open it again.
    const opener = "opener" in placed.current ? placed.current.opener : undefined;
    const away = (event: PointerEvent) => {
      const on = event.target as Node;
      if (!menu.current?.contains(on) && !opener?.contains(on)) close.current(false);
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
  const run = (row: MenuAction) => {
    if (isDead(row)) return;
    if (row.sub) return enter(row.label);
    if (row.stays) {
      row.run?.();
      return redraw();
    }
    // The focus goes back first, so that what the row does can take it somewhere else.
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

  const card = `menu fx-menu${look === "analysis" ? " an-menu" : ""}`;
  return createPortal(
    <div
      ref={menu}
      className={card}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onPointerMove={aim.onMove}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <Rows rows={rowsWith(model, typeof rows === "function" ? rows() : rows)}>
        {(row) =>
          row.sub ? (
            <div className="fx-host" role="none">
              <Row
                row={row}
                look={look}
                open={open === row.label}
                onOpen={(event) =>
                  aim.onRow(event, () => setOpen(isDead(row) ? undefined : row.label))
                }
                onRun={run}
              />
              {open === row.label && (
                <div className={`${card} is-sub`} role="menu" aria-label={row.label}>
                  <Rows rows={row.sub}>
                    {(child) => <Row row={child} look={look} onRun={run} />}
                  </Rows>
                </div>
              )}
            </div>
          ) : (
            <Row
              row={row}
              look={look}
              onOpen={(event) => aim.onRow(event, () => setOpen(undefined))}
              onRun={run}
            />
          )
        }
      </Rows>
    </div>,
    document.body,
  );
}

/** A button that opens a menu under itself, and closes it when pressed again. Without `children` it is the "…" button. */
export function MenuButton({
  label,
  name,
  rows,
  look,
  align,
  className = "btn btn-ghost btn-icon btn-sm",
  title,
  id,
  disabled,
  buttonRef,
  onOpen,
  commands,
  children,
}: {
  /** The name of the menu. */
  label: string;
  /** The name of the button, when its content does not say it; the "…" button takes the menu's. */
  name?: string;
  rows: MenuRows;
  look?: MenuLook;
  align?: "start";
  className?: string;
  title?: string;
  id?: string;
  /** Why the whole menu cannot be used now, in words: the button is disabled, with this as its title. */
  disabled?: string | undefined;
  /** For who sends the focus back to the button. */
  buttonRef?: RefObject<HTMLButtonElement | null>;
  /** Called as the menu opens (a row selects itself first). */
  onOpen?(): void;
  /** Of what its rows are ("Library", "This file"), for a menu of the whole place: they are commands too (ADR-0109). */
  commands?: string | undefined;
  children?: ReactNode;
}) {
  useMenuCommands(disabled === undefined ? commands : undefined, rows);
  const own = useRef<HTMLButtonElement>(null);
  const button = buttonRef ?? own;
  const [opener, setOpener] = useState<HTMLElement>();
  const said = name ?? (children === undefined ? label : undefined);
  return (
    <>
      <button
        ref={button}
        className={className}
        type="button"
        id={id}
        aria-label={said}
        aria-haspopup="menu"
        aria-expanded={opener !== undefined}
        disabled={disabled !== undefined}
        title={disabled ?? title ?? (children === undefined ? said : undefined)}
        onClick={(event) => {
          if (opener !== undefined) return setOpener(undefined);
          onOpen?.();
          setOpener(event.currentTarget);
        }}
      >
        {children ?? <Icon name="more" />}
      </button>
      {opener !== undefined && (
        <Menu
          label={label}
          rows={rows}
          at={align === undefined ? { opener } : { opener, align }}
          look={look}
          onClose={(refocus) => {
            setOpener(undefined);
            if (refocus) button.current?.focus();
          }}
        />
      )}
    </>
  );
}
