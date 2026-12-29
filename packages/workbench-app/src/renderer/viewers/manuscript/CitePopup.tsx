import { useLingui } from "@lingui/react/macro";
import { useEffect, useLayoutEffect, useRef } from "react";
import { Icon } from "../../ui/Icon";
import { INSERT_KINDS } from "./insertKinds";
import type { Choice } from "./useCompletions";

/** The height of a line of the editor, and a little air. */
const LINE = 25;

/**
 * The list the editor opens after `\\cite{` and after the macros of the project, drawn as files-manuscript.html #complete draws
 * it: one row per reference, its key and who wrote it, or the value or the title of what the project keeps.
 */
export function CitePopup({
  list,
  rows,
  selected,
  top,
  onPick,
}: {
  /** The macro whose argument is being typed; "cite" for a citation. */
  list: string;
  rows: readonly Choice[];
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
      names: t`What goes here`,
    }[list] ?? t`Citations from the library`;
  return (
    <div className="cite-pop menu" role="listbox" aria-label={name} ref={node}>
      {rows.map((row, index) => {
        const own =
          "window" in row ? INSERT_KINDS.find(({ kind }) => kind === row.window) : undefined;
        const option = "option" in row ? row.option : undefined;
        return (
          <button
            className={own === undefined ? "menu-item" : "menu-item pick-row-open"}
            type="button"
            role="option"
            key={own?.kind ?? `${index} ${option?.key}`}
            data-insert={own?.kind}
            aria-selected={index === selected}
            aria-disabled={option?.disabled || undefined}
            title={option?.disabled ? option.hint : option?.title}
            // The editor keeps the focus: a click chooses without taking the caret away.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(index)}
          >
            {own !== undefined ? (
              <>
                <Icon name={list === "insert" ? own.icon : "search"} />
                <span>{list === "insert" ? i18n._(own.row) : t`Search and preview…`}</span>
              </>
            ) : (
              "option" in row && (
                <>
                  <Icon name={row.option.disabled ? "alert" : row.icon} />
                  <span className="cite-id">{row.option.key}</span>
                  <span className="hint">{row.option.hint}</span>
                </>
              )
            )}
          </button>
        );
      })}
    </div>
  );
}
