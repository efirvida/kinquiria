/** Figures, charts read as data, and tables: the schemas of the protocol. Browser-safe: no Node import. */
import { empty } from "./common-schemas.js";
import { anything, array, int, lit, nonEmpty, num, object, oneOf, str } from "./schema.js";

const chartAxisReading = object({
  label: str(),
  scale: oneOf(["linear", "log10", "log2", "ln", "date", "category"]),
  from: str(),
  to: str(),
});

const chartReading = object(
  { shows: str(), x: chartAxisReading, y: chartAxisReading, series: array(str()) },
  { kind: oneOf(["points", "lines", "bars"]) },
);

/** What the build says about the bibliography it wrote (`manuscript.build`); each is absent when there is nothing to say. */
const chartArea = object({ left: num(), top: num(), right: num(), bottom: num() });

export const FIGURES_METHODS = {
  /**
   * A new `data/charts/<name>.chart.json` (ADR-0082) for a figure: `picture` is what is seen of it, as a PNG, which is kept
   * beside it; a figure that is an image of the project already is named by `source.path` and has no copy.
   */
  "charts.create": {
    params: object({ chart: anything(), name: nonEmpty() }, { picture: str() }),
    result: object({ path: nonEmpty() }),
  },
  /** Keeps the picture of a part of a figure for a chart that is there already, under a name of its own. */
  "charts.picture": {
    params: object({ path: nonEmpty(), picture: nonEmpty() }),
    result: object({ path: nonEmpty() }),
  },
  /** The parts of a figure that the charts of the project read, by the picture of the whole figure. */
  "charts.parts": {
    params: object({ picture: nonEmpty() }),
    result: object({ parts: array(object({ path: nonEmpty(), part: chartArea })) }),
  },
  /** Who would see a picture that the agent is asked about. `reason`: why it cannot be asked now. */
  "pictures.looker": {
    params: empty,
    result: object({}, { provider: nonEmpty(), local: lit(true), reason: nonEmpty() }),
  },
  /**
   * Sends one picture (a PNG as a data URL) to the person's model, which says the kind of chart, what its axes read and what its
   * series are called; never a value of a point (ADR-0082). Asked only by a person who has seen the picture and who gets it.
   */
  "charts.look": {
    params: object({ picture: nonEmpty() }),
    result: object({ reading: chartReading, by: nonEmpty() }),
  },
  /**
   * Writes the table of a chart from its saved file, `<name>.csv` beside it. `changed` and nothing written when the table there is
   * not the one the chart wrote last (somebody changed it), unless `replace` says to.
   */
  "charts.table": {
    params: object({ path: nonEmpty() }, { replace: lit(true) }),
    result: object({ path: nonEmpty(), rows: int() }, { changed: lit(true) }),
  },
  /**
   * Keeps the table of a saved chart for a manuscript, as a paper prints it, and makes the reference that names it. `title` is its
   * caption. The same table again is the same reference.
   */
  "charts.keep": {
    params: object({ path: nonEmpty(), title: nonEmpty() }),
    result: object({ reference: nonEmpty() }),
  },
  /**
   * A new `figures/<name>.kqfigure` (ADR-0088) with these pictures of the project in its first row; none makes it empty. A name
   * that is taken gets a number.
   */
  "figures.create": {
    params: object({ name: nonEmpty(), pictures: array(nonEmpty()) }),
    result: object({ path: nonEmpty() }),
  },
  /**
   * A picture as a panel: its hash now, its size in its own units, and what is drawn of it in the figure, made safe, as a data URL
   * to look at. `text`: the smallest and the largest letter of a drawing. `leftOut`: some of the drawing cannot be printed.
   * `recorded`: the run that made it is known, with its code. Refused in words when it cannot be a panel.
   */
  "figures.panel": {
    params: object({ path: nonEmpty() }),
    result: object(
      {
        hash: nonEmpty(),
        width: num(),
        height: num(),
        kind: oneOf(["raster", "svg"]),
        url: nonEmpty(),
      },
      {
        text: object({ smallest: num(), largest: num() }),
        leftOut: lit(true),
        recorded: lit(true),
      },
    ),
  },
  /**
   * Writes the pictures of a saved figure beside it, `<name>.svg` and `<name>.png`. `changed`, and nothing written, when one that is
   * there is not the one the figure wrote last, unless `replace` says to. Refused while a panel changed or is missing.
   */
  "figures.make": {
    params: object({ path: nonEmpty() }, { replace: lit(true) }),
    result: object({ svg: nonEmpty(), png: nonEmpty() }, { changed: nonEmpty() }),
  },
  /** Keeps the picture of a saved figure for a manuscript, and makes the reference that names it, with its caption. */
  "figures.keep": {
    params: object({ path: nonEmpty() }),
    result: object({ reference: nonEmpty() }),
  },
  /**
   * Asks the person's model once for a caption and an alternative text, from the code and the output recorded for the panels of a
   * saved figure. A sentence with a number that is not in them is left out, and counted. Nothing is written.
   */
  "figures.words": {
    params: object({ path: nonEmpty() }),
    result: object({ caption: str(), alt: str(), by: nonEmpty(), leftOut: int() }),
  },
  /**
   * Keeps a table that was read from a page: its CSV in `data/tables/`, and beside it (`.table.json`) the cells as they are printed,
   * what the person changed and where it is from (ADR-0004, amendment of 2026-12-24). A name that is taken gets a number.
   */
  "tables.create": {
    params: object({ table: anything(), name: nonEmpty() }),
    result: object({ path: nonEmpty(), printed: nonEmpty() }),
  },
} as const;
