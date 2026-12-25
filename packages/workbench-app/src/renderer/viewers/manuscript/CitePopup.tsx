import { useLingui } from "@lingui/react/macro";
import { useEffect, useLayoutEffect, useRef } from "react";
import { Icon, type IconName } from "../../ui/Icon";
import type { CiteOption } from "./citations";
import type { InsertKind } from "./InsertDialog";
import { INSERT_KINDS } from "./insertKinds";

/** The height of a line of the editor, and a little air. */
const LINE = 25;

/**
 * The list the editor opens after `\\cite{` and after the macros of the project, drawn as files-manuscript.html #complete draws
 * it: one row per reference, its key and who wrote it, or the value or the title of what the project keeps.
 */
export function CitePopup({
  list,
  icon,
  options,
  windows,
  selected,
  top,
  onPick,
}: {
  /** The macro whose argument is being typed; "cite" for a citation. */
  list: string;
  icon: IconName;
  options: readonly CiteOption[];
  /** The rows after them, which open the window of Insert. */
  windows: readonly InsertKind[];
  selected: number;
  top: number;
  onPick(index: number): void;
}) {
  const { t, i18n } = useLingui();
  const node = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the row that is selected is brought into view.
  useEffect(() => {
    node.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  // Under the line of the caret; over it when there is no room under it.
  useLayoutEffect(() => {
    const pop = node.current;
    const room = pop?.parentElement?.clientHeight ?? 0;
    if (!pop) return;
    const over = top - LINE - pop.offsetHeight;
    pop.style.top = `${top + pop.offsetHeight > room && over >= 0 ? over : top}px`;
  });
  const name =
    {
      kqfigure: t`Figures you kept`,
      kqtable: t`Tables you kept`,
      kqcaption: t`Figures and tables you kept`,
      kqvalue: t`Values of your claims and tables`,
      kqcite: t`Passages you noted`,
      kqnote: t`Your notes`,
      insert: t`Insert`,
    }[list] ?? t`Citations from the library`;
  return (
    <div className="cite-pop menu" role="listbox" aria-label={name} ref={node}>
      {options.map((option, index) => (
        <button
          className="menu-item"
          type="button"
          role="option"
          key={option.key}
          aria-selected={index === selected}
          {...(option.disabled
            ? { "aria-disabled": true, title: option.hint }
            : { title: option.title })}
          // The editor keeps the focus: a click chooses without taking the caret away.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(index)}
        >
          <Icon name={option.disabled ? "alert" : icon} />
          <span className="cite-id">{option.key}</span>
          <span className="hint">{option.hint}</span>
        </button>
      ))}
      {INSERT_KINDS.filter(({ kind }) => windows.includes(kind)).map(
        ({ kind, icon: own, row }, at) => (
          <button
            className="menu-item pick-row-open"
            type="button"
            role="option"
            key={kind}
            data-insert={kind}
            aria-selected={options.length + at === selected}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(options.length + at)}
          >
            <Icon name={list === "insert" ? own : "search"} />
            <span>{list === "insert" ? i18n._(row) : t`Search and preview…`}</span>
          </button>
        ),
      )}
    </div>
  );
}
