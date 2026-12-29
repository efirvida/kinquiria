import { useLingui } from "@lingui/react/macro";
import type { CSSProperties } from "react";
import { useRoving } from "../../ui/roving";
import type { Structure } from "./useManuscript";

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
