import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useState } from "react";
import {
  type ChartData,
  csvOf,
  fileStem,
  type PictureKind,
  pictureFile,
  pictureOf,
  saveFile,
} from "./chart-export";
import { Icon } from "./Icon";
import type { MenuRow } from "./Menu";

/** A number as a table shows it: six digits are enough to read, and the file has them all. */
const shown = (value: string | number): string | number =>
  typeof value === "number" && !Number.isInteger(value) ? Number(value.toPrecision(6)) : value;

/** The numbers of a chart as a table. */
export function NumbersTable({ head, rows }: ChartData) {
  return (
    <table className="analysis-table">
      <thead>
        <tr>
          {head.map((name, column) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two columns may have one name; a column is its place
            <th scope="col" key={column}>
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: two works can have the same title and count
          <tr key={index}>
            <th scope="row">{shown(row[0] ?? "")}</th>
            {row.slice(1).map((value, column) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the cells of a row never move
              <td key={column}>{shown(value)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What a drawing with numbers leaves as: a picture of three kinds and its numbers (library-ui.js `exportRows`). */
export function useFileRows(): (options: {
  save(kind: PictureKind): void;
  csv(): void;
  more?: readonly MenuRow[];
  /** What the files always have. */
  note: string;
}) => readonly MenuRow[] {
  const { t } = useLingui();
  return ({ save, csv, more = [], note }) => [
    { label: "SVG", icon: "image", run: () => save("svg") },
    { label: "PNG", icon: "image", run: () => save("png") },
    { label: "PDF", icon: "file-text", run: () => save("pdf") },
    { label: t`Data as CSV`, icon: "table", run: csv },
    ...more,
    { note },
  ];
}

/** "Export" of the menu of a chart: its picture and its numbers as files, and what to say when a picture fails. */
export function useChartExport({
  title,
  caption,
  data,
  drawn = data,
  drawing,
  key,
  note,
  more = [],
}: {
  title: string;
  /** Written in every file: a chart leaves the application without the page around it. */
  caption: string;
  data: ChartData;
  /** The rows on screen, for the picture of a ranking. */
  drawn?: ChartData;
  /** The drawing on the page; none for a ranking, which the page draws as a list. */
  drawing(): SVGSVGElement | null;
  /** The names of the colours, when the page writes them beside the drawing. */
  key?: () => Element | null;
  /** What the menu says the files always have. */
  note: string;
  more?: readonly MenuRow[];
}): { row: MenuRow; failed: ReactNode } {
  const { t } = useLingui();
  const fileRows = useFileRows();
  const [failed, setFailed] = useState(false);
  const save = (kind: PictureKind) => {
    setFailed(false);
    pictureFile(pictureOf(title, caption, drawn, drawing(), key?.() ?? null), kind).then(
      (file) => saveFile(`${fileStem(title)}.${kind}`, file),
      () => setFailed(true),
    );
  };
  return {
    row: {
      label: t`Export`,
      icon: "download",
      sub: fileRows({
        save,
        csv: () => saveFile(`${fileStem(title)}.csv`, csvOf(caption, data), "text/csv"),
        more,
        note,
      }),
    },
    failed: failed && (
      <p className="notice is-error" role="alert">
        <Icon name="alert" />
        {t`The picture could not be made.`}
      </p>
    ),
  };
}
