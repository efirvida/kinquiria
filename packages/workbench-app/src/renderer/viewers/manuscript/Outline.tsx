import { useLingui } from "@lingui/react/macro";
import { type CSSProperties, type KeyboardEvent, useRef, useState } from "react";
import type { Structure } from "./useManuscript";

/** Arrow keys, Home and End move the focus along a list of buttons, and Enter or Space press one. */
export function useRoving(count: number) {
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

/** The sections of the whole manuscript, the second section of the side panel; an entry moves the text to its place. */
export function Outline({
  outline,
  current,
  onGoTo,
}: {
  outline: Structure["outline"];
  /** The entry the caret is under. */
  current: number;
  onGoTo(file: string, line: number): void;
}) {
  const { t } = useLingui();
  const nav = useRoving(outline.length);
  const top = Math.min(...outline.map((item) => item.level));
  return (
    <>
      {outline.length === 0 && <p className="empty">{t`No sections in this file.`}</p>}
      <ul className="tree" aria-label={t`Outline`} onKeyDown={nav.onKeyDown}>
        {outline.map((item, index) => (
          <li key={`${item.file}:${item.line}`}>
            <button
              className="tree-row"
              type="button"
              ref={nav.ref(index)}
              aria-current={index === current || undefined}
              tabIndex={nav.tabIndex(index)}
              style={{ "--lvl": item.level - top } as CSSProperties}
              onFocus={nav.onFocus(index)}
              onClick={() => onGoTo(item.file, item.line)}
            >
              <span className="label">
                {item.number !== undefined && `${item.number}\u2002`}
                {item.title}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
