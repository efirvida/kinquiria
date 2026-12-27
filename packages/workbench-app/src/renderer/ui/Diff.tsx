import { Plural, Trans } from "@lingui/react/macro";
import { Fragment, type ReactNode, useId, useState } from "react";
import type { DiffRow } from "./diff-rows";
import { Icon, type IconName } from "./Icon";

/** The words that go struck through, and the words that come after them. `by`: the colour of who suggests it. */
export const WordDiff = ({
  removed,
  added,
  by = "by-agent",
}: {
  removed: string;
  added: string;
  by?: string;
}) => (
  <div className="diff">
    {removed.trim() !== "" && (
      <>
        <del className={`tc ${by}`}>{removed.trim()}</del>{" "}
      </>
    )}
    {added.trim() !== "" && <ins className={`tc ${by}`}>{added.trim()}</ins>}
  </div>
);

/** The rows drawn before the person asks for all of them. */
const MOST_ROWS = 40;

/**
 * A change in whole lines, or code as it is, with what differs marked. A long one says how many lines it leaves out and
 * shows them when asked; `cut` lines did not reach the window at all, and that is said too (ADR-0046).
 */
export function LineDiff({
  rows,
  label,
  gutter = true,
  cut = 0,
  by = "by-agent",
  children,
}: {
  rows: readonly DiffRow[];
  label: string;
  /** Draw the signs of a change; code has none. */
  gutter?: boolean;
  cut?: number;
  /** The colour of who changes it. */
  by?: string;
  /** Words that stand for the rows. */
  children?: ReactNode;
}) {
  const id = useId();
  const [all, setAll] = useState(false);
  const shown = all || rows.length <= MOST_ROWS ? rows : rows.slice(0, MOST_ROWS);
  const more = rows.length - shown.length;
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup's markup is a div with role="group" */}
      <div className="diff" role="group" aria-label={label} id={id}>
        {children}
        {shown.map((row, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are a fixed rendering of the change
          <span className={`ctx${row.sign === " " ? "" : " is-changed"}`} key={index}>
            {row.line !== undefined && <span className="ln">{row.line}</span>}
            {gutter && (
              <span className="gutter" aria-hidden="true">
                {row.sign === " " ? "" : row.sign === "-" ? "−" : row.sign}
              </span>
            )}
            {/* An empty line has its height, as in the editor. */}
            {row.parts.every((part) => part.text === "") && <br />}
            {row.parts.map((part, at) => {
              const key = `${index}-${at}`;
              if (part.mark !== true)
                return row.sign === " " && part.text.trimStart().startsWith("#") ? (
                  <span className="c" key={key}>
                    {part.text}
                  </span>
                ) : (
                  <Fragment key={key}>{part.text}</Fragment>
                );
              return row.sign === "-" ? (
                <del className={`tc ${by}`} key={key}>
                  {part.text}
                </del>
              ) : (
                <ins className={`tc ${by}`} key={key}>
                  {part.text}
                </ins>
              );
            })}
          </span>
        ))}
      </div>
      {more > 0 && (
        <p className="proposal-where">
          <Plural
            value={more}
            one="# more line is not shown."
            other="# more lines are not shown."
          />
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            aria-controls={id}
            onClick={() => setAll(true)}
          >
            <Trans>Show all</Trans>
          </button>
        </p>
      )}
      {cut > 0 && (all || more === 0) && (
        <p className="proposal-where">
          <Plural
            value={cut}
            one="It is too long to show whole: # line is left out."
            other="It is too long to show whole: # lines are left out."
          />
        </p>
      )}
    </>
  );
}

/** One line under a suggestion: what was checked of it, or why it cannot be accepted. */
export const SuggestionCheck = ({
  icon,
  warn = false,
  children,
}: {
  icon: IconName;
  warn?: boolean;
  children: ReactNode;
}) => (
  <p className={warn ? "rv-check is-warn" : "rv-check"}>
    <Icon name={icon} />
    <span>{children}</span>
  </p>
);

/** Who suggests, what, and where or when: the first line of every suggestion. */
export const ProposalHead = ({
  who,
  children,
  what,
  end,
}: {
  /** The mark of a person; the agent's without it. */
  who?: ReactNode;
  children: ReactNode;
  what?: ReactNode;
  /** `span.when`: the line it is on, or the time. */
  end?: ReactNode;
}) => (
  <div className="proposal-head">
    {who ?? <Icon name="sparkle" className="ico-agent" />}
    <span className="label">{children}</span>
    {what !== undefined && <span className="what">{what}</span>}
    {end}
  </div>
);
