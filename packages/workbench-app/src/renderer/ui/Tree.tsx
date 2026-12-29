import {
  type ComponentProps,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
} from "react";
import { Icon } from "./Icon";

const rowsOf = (tree: Element | null): HTMLElement[] => [
  ...(tree?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? []),
];
const levelOf = (row: Element): number => Number(row.getAttribute("aria-level") ?? 1);

/** The row that an arrow, Home or End goes to from `at`; `undefined` when the key is not one of the tree. */
function goTo(key: string, rows: readonly HTMLElement[], at: number): HTMLElement | undefined {
  const row = rows[at];
  if (row === undefined) return undefined;
  switch (key) {
    case "ArrowDown":
      return rows[at + 1] ?? row;
    case "ArrowUp":
      return rows[at - 1] ?? row;
    case "Home":
      return rows[0];
    case "End":
      return rows.at(-1);
    case "ArrowRight": {
      const next = rows[at + 1];
      return next !== undefined && levelOf(next) > levelOf(row) ? next : row;
    }
    case "ArrowLeft":
      return rows.slice(0, at).findLast((one) => levelOf(one) < levelOf(row)) ?? row;
  }
}

/**
 * A tree of the side panels (WAI-ARIA): one flat list of rows with their levels, one stop of Tab for all of it, and the
 * arrow keys between rows. A row is a `TreeRow`, or a link with the role of one.
 */
export function Tree({
  label,
  several,
  children,
}: {
  label: string;
  /** More than one row can be selected. */
  several?: boolean | undefined;
  children: ReactNode;
}) {
  const tree = useRef<HTMLUListElement>(null);
  const stopAt = (stop: Element | undefined) => {
    for (const row of rowsOf(tree.current)) row.tabIndex = row === stop ? 0 : -1;
  };
  // After every drawing: the row the keyboard is on, else the one that is shown, else the first.
  useLayoutEffect(() => {
    const rows = rowsOf(tree.current);
    const shown = (name: string) => rows.find((row) => row.matches(name));
    stopAt(
      shown(":focus") ??
        shown('[aria-selected="true"], [aria-current]:not([aria-current="false"])') ??
        rows[0],
    );
  });
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
    const rows = rowsOf(tree.current);
    const to = goTo(event.key, rows, rows.indexOf(event.target as HTMLElement));
    if (to === undefined) return;
    event.preventDefault();
    to.focus();
  };
  return (
    <ul
      ref={tree}
      className="tree"
      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockups draw every tree as a list
      role="tree"
      aria-label={label}
      aria-multiselectable={several}
      onKeyDown={onKeyDown}
      onFocus={(event) => stopAt(event.target)}
    >
      {children}
    </ul>
  );
}

/** One row: Enter and Space pick it, and → and ← open and close it when it has rows under it. */
export function TreeRow({
  level = 1,
  indent = false,
  open,
  selected,
  onPick,
  onTurn,
  onKeyDown,
  className,
  children,
  ...rest
}: Omit<ComponentProps<"li">, "role" | "onClick"> & {
  level?: number;
  /** The depth is drawn; a tree whose mockup draws it with a class of its own does not ask for it. */
  indent?: boolean;
  /** Whether the rows under it are shown; absent when it has none. */
  open?: boolean | undefined;
  selected?: boolean | undefined;
  onPick(): void;
  /** Opens or closes it. */
  onTurn?: (() => void) | undefined;
}) {
  return (
    // biome-ignore lint/a11y/useFocusableInteractive: the tree gives its one stop of Tab to a row, after every drawing
    <li
      {...rest}
      className={className === undefined ? "tree-row" : `tree-row ${className}`}
      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockups draw the rows as list items
      role="treeitem"
      aria-level={level}
      aria-expanded={open}
      aria-selected={selected}
      {...(indent && { style: { "--lvl": level - 1 } as CSSProperties })}
      onClick={onPick}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented) return;
        const turns = open !== undefined && event.key === (open ? "ArrowLeft" : "ArrowRight");
        if (event.key === "Enter" || event.key === " ") onPick();
        else if (turns && onTurn !== undefined) onTurn();
        else return;
        event.preventDefault();
      }}
    >
      {children}
    </li>
  );
}

/** The arrow of a row, or its place when it has none. `onTurn`: the arrow opens and closes, and the row does something else. */
export function Twisty({
  open,
  onTurn,
}: {
  open: boolean | undefined;
  onTurn?: (() => void) | undefined;
}) {
  if (open === undefined) return <span className="twisty-gap" />;
  const icon = open ? "chevron-down" : "chevron-right";
  if (onTurn === undefined) return <Icon name={icon} className="twisty" />;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: the keyboard uses the arrow keys of the tree
    <span
      className="twisty"
      onClick={(event) => {
        event.stopPropagation();
        onTurn();
      }}
    >
      <Icon name={icon} />
    </span>
  );
}
