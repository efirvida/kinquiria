import { useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, useState } from "react";

/** How many rows a ranking shows until the person asks for all of them. */
export const TOP = 5;

/** A list of rows is one stop of the Tab key: the arrows go through its rows, Enter shows the works. */
export function useRankRows(choose: (index: number) => void) {
  const [active, setActive] = useState(0);
  const [selected, setSelected] = useState<number>();
  const pick = (index: number) => {
    setActive(index);
    setSelected(index);
    choose(index);
  };
  return (index: number) => ({
    className: "lb-rank",
    tabIndex: index === active ? 0 : -1,
    "aria-selected": selected === index,
    onClick: () => pick(index),
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const row = event.currentTarget;
      const to =
        event.key === "ArrowDown"
          ? row.nextElementSibling
          : event.key === "ArrowUp"
            ? row.previousElementSibling
            : null;
      if (to instanceof HTMLElement) {
        event.preventDefault();
        setActive(event.key === "ArrowDown" ? index + 1 : index - 1);
        to.focus();
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        pick(index);
      }
    },
  });
}

/** "Show all N" under a list that shows only its first rows. */
export function ShowAll({
  total,
  open,
  controls,
  onToggle,
}: {
  total: number;
  open: boolean;
  controls: string;
  onToggle(): void;
}) {
  const { t } = useLingui();
  return (
    <button
      className="btn btn-ghost btn-sm rank-disclosure"
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      hidden={total <= TOP}
      onClick={onToggle}
    >
      {open ? t`Show the first ${TOP}` : t`Show all ${total}`}
    </button>
  );
}

export interface RankRow {
  readonly key: string;
  readonly label: string;
  readonly count: number;
}

const width = (count: number, of: number) => ({
  width: `${Math.min(100, (100 * count) / Math.max(1, of))}%`,
});

/** Names in the order of how often they are there; a row opens its works beside the page. */
export function Ranking({
  id,
  label,
  rows,
  of,
  unit,
  open,
  onToggle,
  onChoose,
}: {
  id: string;
  label: string;
  rows: readonly RankRow[];
  /** What a full bar is. */
  of: number;
  unit: string;
  open: boolean;
  onToggle(): void;
  onChoose(row: RankRow): void;
}) {
  const { t } = useLingui();
  const shown = open ? rows : rows.slice(0, TOP);
  const props = useRankRows((index) => {
    const row = shown[index];
    if (row !== undefined) onChoose(row);
  });
  return (
    <>
      <ol
        className="analysis-ranking"
        id={`${id}-list`}
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup's ranking is an ordered list of options
        role="listbox"
        aria-label={label}
      >
        {shown.map((row, index) => (
          // biome-ignore lint/a11y/useFocusableInteractive lint/a11y/useKeyWithClickEvents: `props` holds the tab index and the keys
          <li
            key={row.key}
            // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup's ranking is an ordered list of options
            role="option"
            {...props(index)}
          >
            <span className="rank-number">{index + 1}</span>
            <span className="rank-label">
              <span className="rank-link">{row.label}</span>
              <span className="rank-track">
                <span style={width(row.count, of)} />
              </span>
            </span>
            <b>{row.count}</b>
            <span className="rank-unit">{unit}</span>
          </li>
        ))}
        {shown.length === 0 && (
          <li
            // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup's ranking is an ordered list of options
            role="option"
            aria-disabled="true"
            aria-selected="false"
            tabIndex={-1}
          >
            {t`Nothing in this selection.`}
          </li>
        )}
      </ol>
      <ShowAll total={rows.length} open={open} controls={`${id}-list`} onToggle={onToggle} />
    </>
  );
}

/** How many works fall in each range of citations. */
export function Bins({
  rows,
  of,
}: {
  rows: readonly { readonly key: string; readonly count: number }[];
  of: number;
}) {
  const { t } = useLingui();
  return (
    <ol
      className="analysis-ranking snapshot-bins"
      id="snapshot-list"
      aria-label={t`Works by number of citations`}
    >
      {rows.map(({ key, count }) => (
        <li key={key}>
          <span className="rank-label">
            {t`${key} citations`}
            <span className="rank-track">
              <span style={width(count, of)} />
            </span>
          </span>
          <b>{count}</b>
          <span className="rank-unit">{t`works`}</span>
        </li>
      ))}
    </ol>
  );
}
