import { Trans, useLingui } from "@lingui/react/macro";
import { Icon } from "../../ui/Icon";
import { useRoving } from "../../ui/roving";
import type { FloatRow, Floats } from "./floats";
import { type KeptChoice, sinceKept, whyNot } from "./references";

/** What a person has to know of a kept file before it is sent: it cannot go in, or something happened to it since. */
const wordsOf = (one: KeptChoice): string[] => {
  const lost = whyNot(one);
  return lost === undefined ? sinceKept(one) : [`${lost}.`];
};

/**
 * The figures and the tables of the manuscript in their order (files-manuscript.html), with what a person has to know of each
 * before sending it, and the kept ones that are not in the text. One of the text is gone to; one that is not is put in.
 */
export function FloatList({
  floats: { rows, left },
  onGoTo,
  onInsert,
}: {
  floats: Floats;
  onGoTo(file: string, line: number): void;
  onInsert(kind: "figure" | "table", id: string): void;
}) {
  const { t } = useLingui();
  const nav = useRoving(rows.length);
  const leftNav = useRoving(left.length);
  const nameOf = ({ kind, number }: FloatRow) =>
    number === undefined ? undefined : kind === "figure" ? t`Figure ${number}` : t`Table ${number}`;
  const saidOf = (row: FloatRow) => [
    ...row.unknown.map((id) => t`The project does not have ${id}.`),
    ...row.kept.flatMap(wordsOf),
  ];
  const titleOf = (one: KeptChoice) => one.title || one.id;
  return (
    <>
      {rows.length === 0 && (
        <p className="empty">
          <Trans>No figures or tables in the text yet.</Trans>
        </p>
      )}
      <ul className="tree" aria-label={t`Figures and tables`} onKeyDown={nav.onKeyDown}>
        {rows.map((row, index) => {
          const said = saidOf(row).join(" ");
          const name = nameOf(row);
          return (
            <li key={`${row.file}:${row.line}:${row.kind}:${row.title}`}>
              <button
                className="tree-row"
                type="button"
                ref={nav.ref(index)}
                tabIndex={nav.tabIndex(index)}
                onFocus={nav.onFocus(index)}
                onClick={() => onGoTo(row.file, row.line)}
                title={said || row.title || undefined}
              >
                <Icon name={row.kind === "figure" ? "image" : "table"} />
                <span className="label">
                  {name !== undefined && `${name}\u2002`}
                  {row.title ||
                    (name === undefined
                      ? row.kind === "figure"
                        ? t`Figure with no caption`
                        : t`Table with no caption`
                      : "")}
                </span>
                {said !== "" && <Icon name="alert" className="is-inconclusive" label={said} />}
              </button>
            </li>
          );
        })}
      </ul>
      {left.length > 0 && (
        <>
          <div className="section-label">
            <span id="fx-floats-left">
              <Trans>Kept and not in the text</Trans>
            </span>
            <span className="count">{left.length}</span>
          </div>
          <ul className="tree" aria-labelledby="fx-floats-left" onKeyDown={leftNav.onKeyDown}>
            {left.map(({ kind, choice }, index) => {
              const said = wordsOf(choice).join(" ");
              return (
                <li key={choice.id}>
                  <button
                    className="tree-row"
                    type="button"
                    ref={leftNav.ref(index)}
                    tabIndex={leftNav.tabIndex(index)}
                    onFocus={leftNav.onFocus(index)}
                    onClick={() => onInsert(kind, choice.id)}
                    title={said || t`Put it in the text…`}
                  >
                    <Icon name={kind === "figure" ? "image" : "table"} />
                    <span className="label">{titleOf(choice)}</span>
                    {said !== "" && <Icon name="alert" className="is-inconclusive" label={said} />}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </>
  );
}
