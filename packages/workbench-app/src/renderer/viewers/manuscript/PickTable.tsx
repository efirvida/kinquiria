import type { Methods } from "@kinquiria/workbench-server/protocol";
import type { ReactNode } from "react";

export type TableRows = Methods["files.rows"]["result"];

/** A table the person kept, beside the list of the window of Insert. `cell` draws what can be pressed in it. */
export function PickTable({
  table,
  cell,
}: {
  table: Pick<TableRows, "columns" | "rows">;
  cell?: (text: string, row: number, column: number) => ReactNode;
}) {
  return (
    <div className={cell === undefined ? "pick-table" : "pick-table is-cells"}>
      <table className="table">
        <thead>
          <tr>
            {table.columns.map((name, at) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: two columns can have one name; their place is what they are.
              <th key={at}>{name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, line) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a row is its place in the file.
            <tr key={line}>
              {row.map((text, at) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the same.
                <td key={at}>{cell === undefined ? text : cell(text, line, at)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
