/** The changes of a figure of several panels, each a new figure. A panel is known by its place in the order of the letters. */
import { type FigureFile, type FigurePanel, type FigureRow, panelsOf } from "@kinquiria/formats";

/** What the page of a figure changes, without what is written of its pictures. */
type Rows = readonly FigureRow[];

/** The row of a panel, and its place in it. */
export function placeOf({ rows }: FigureFile, at: number): { row: number; place: number } {
  let before = 0;
  for (const [row, { panels }] of rows.entries()) {
    if (at < before + panels.length) return { row, place: at - before };
    before += panels.length;
  }
  return { row: rows.length - 1, place: 0 };
}

const withRows = (figure: FigureFile, rows: Rows): FigureFile => ({
  ...figure,
  rows: rows.filter(({ panels }) => panels.length > 0),
});

/** A panel more at the end of a row, or in a new one; and where it is then. */
export function addPanel(
  figure: FigureFile,
  row: number | undefined,
  panel: FigurePanel,
): { figure: FigureFile; at: number } {
  if (row === undefined)
    return {
      figure: { ...figure, rows: [...figure.rows, { panels: [panel] }] },
      at: panelsOf(figure).length,
    };
  const rows = figure.rows.map((one, i) => (i === row ? { panels: [...one.panels, panel] } : one));
  return {
    figure: { ...figure, rows },
    at: panelsOf({ rows: rows.slice(0, row + 1) }).length - 1,
  };
}

export function changePanel(
  figure: FigureFile,
  at: number,
  change: Partial<FigurePanel>,
): FigureFile {
  const { row, place } = placeOf(figure, at);
  return withRows(
    figure,
    figure.rows.map((one, i) =>
      i !== row
        ? one
        : { panels: one.panels.map((panel, j) => (j === place ? { ...panel, ...change } : panel)) },
    ),
  );
}

export function removePanel(figure: FigureFile, at: number): FigureFile {
  const { row, place } = placeOf(figure, at);
  return withRows(
    figure,
    figure.rows.map((one, i) =>
      i !== row ? one : { panels: one.panels.filter((_, j) => j !== place) },
    ),
  );
}

/** Whether a panel can go one place back or on: the last one alone in its row has nowhere to go on to. */
export function canMove(figure: FigureFile, at: number, by: -1 | 1): boolean {
  if (by === -1) return at > 0;
  return at < panelsOf(figure).length - 1 || (figure.rows.at(-1)?.panels.length ?? 0) > 1;
}

/** One place back or on in the order of the letters: past the end of its row it goes to the next one, or to a new one. */
export function movePanel(
  figure: FigureFile,
  at: number,
  by: -1 | 1,
): { figure: FigureFile; at: number } {
  if (!canMove(figure, at, by)) return { figure, at };
  const { row, place } = placeOf(figure, at);
  const rows = figure.rows.map(({ panels }) => [...panels]);
  const own = rows[row] as FigurePanel[];
  const [panel] = own.splice(place, 1) as [FigurePanel];
  if (place + by >= 0 && place + by <= own.length) own.splice(place + by, 0, panel);
  else if (by === -1) rows[row - 1]?.push(panel);
  else if (rows[row + 1] === undefined) rows.push([panel]);
  else rows[row + 1]?.unshift(panel);
  const next = withRows(
    figure,
    rows.map((panels) => ({ panels })),
  );
  return { figure: next, at: panelsOf(next).indexOf(panel) };
}
