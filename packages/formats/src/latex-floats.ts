/** The environments that LaTeX numbers as a figure or a table, without the star of the wide ones: the only list of them. */
export const FLOATS: Readonly<Record<string, "figure" | "table">> = {
  figure: "figure",
  wrapfigure: "figure",
  sidewaysfigure: "figure",
  SCfigure: "figure",
  table: "table",
  wraptable: "table",
  sidewaystable: "table",
  longtable: "table",
};
