import { type CSSProperties, type KeyboardEvent, useRef, useState } from "react";
import { baseName } from "../../ui/paths";
import type { OutlineItem } from "./types";

/** Arrow keys, Home and End move the focus along a list of buttons, and Enter or Space press one. */
function useRoving(count: number) {
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const [stop, setStop] = useState(0);
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const at = items.current.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const next =
      event.key === "ArrowDown"
        ? Math.min(at + 1, count - 1)
        : event.key === "ArrowUp"
          ? Math.max(at - 1, 0)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? count - 1
              : -1;
    if (next < 0) return;
    event.preventDefault();
    setStop(next);
    items.current[next]?.focus();
  };
  return {
    onKeyDown,
    ref: (index: number) => (element: HTMLButtonElement | null) => {
      items.current[index] = element;
    },
    tabIndex: (index: number) => (index === Math.min(stop, count - 1) ? 0 : -1),
    onFocus: (index: number) => () => setStop(index),
  };
}

/** The outline of the open file, the second section of the side panel; an entry moves the editor to its line. */
export function Outline({
  path,
  outline,
  onGoTo,
}: {
  path: string;
  outline: readonly OutlineItem[];
  onGoTo(line: number): void;
}) {
  const nav = useRoving(outline.length);
  const top = Math.min(...outline.map((item) => item.level));
  return (
    <>
      {outline.length === 0 && <p className="empty">No sections in this file.</p>}
      <ul className="tree" aria-label={`Outline of ${baseName(path)}`} onKeyDown={nav.onKeyDown}>
        {outline.map((item, index) => (
          <li key={`${item.line}-${item.title}`}>
            <button
              className="tree-row"
              type="button"
              ref={nav.ref(index)}
              tabIndex={nav.tabIndex(index)}
              style={{ "--lvl": item.level - top } as CSSProperties}
              onFocus={nav.onFocus(index)}
              onClick={() => onGoTo(item.line)}
            >
              <span className="twisty-gap" />
              <span className="label">{item.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
