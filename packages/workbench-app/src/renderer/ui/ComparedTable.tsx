import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

type Compared = NonNullable<Methods["results.card"]["result"]["table"]>;

/** A kept table; of two, each value that changed has what it was before it (`del` and `ins`). */
export function TableCells({
  title,
  table,
  className = "",
}: {
  title: string;
  table: Compared;
  className?: string;
}) {
  const { t } = useLingui();
  const right = (at: number) => (table.numbers[at] ? "r" : undefined);
  return (
    <section
      className={`table-scroll ${className}`.trim()}
      aria-label={t`Table, ${title}`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a table that scrolls is reached with the keyboard
      tabIndex={0}
    >
      <table className="table">
        <thead>
          <tr>
            {table.header.map((column, at) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: two columns can have the same name
              <th key={at} scope="col" className={right(at)}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map(({ cells, only }, row) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the rows of a kept table do not move
            <tr key={row}>
              {cells.map(({ text, was }, at) => {
                const changed = was !== undefined || only !== undefined;
                return (
                  <td
                    // biome-ignore lint/suspicious/noArrayIndexKey: nor do its cells
                    key={at}
                    className={[right(at), changed ? "is-changed" : undefined]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    {only === "older" ? (
                      <del>{text}</del>
                    ) : only === "newer" ? (
                      <ins>{text}</ins>
                    ) : was === undefined ? (
                      text
                    ) : (
                      <>
                        <del>{was}</del> <ins>{text}</ins>
                      </>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** What the table does not say by itself: how many values changed, the rows left out, or that the two cannot be compared. */
export function TableFoot({
  table,
  apart,
  className,
}: {
  table: Compared;
  apart?: boolean | undefined;
  className: string;
}) {
  const said: ReactNode[] = [];
  const { compared, total } = table;
  if (apart)
    said.push(
      <Trans key="apart">
        The two tables do not have the same columns or rows, so their values are not compared.
      </Trans>,
    );
  if (compared !== undefined)
    said.push(
      <Trans key="changed">
        {compared.changed} of {compared.values} values changed
      </Trans>,
    );
  const shown = table.rows.length;
  if (shown < total)
    said.push(
      <Trans key="shown">
        {shown} of {total} rows are shown
      </Trans>,
    );
  if (said.length === 0) return null;
  return (
    <p className={className}>{said.flatMap((part, at) => (at === 0 ? [part] : [" · ", part]))}</p>
  );
}
