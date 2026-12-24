/**
 * The data behind a chart (ADR-0082), as files of the project in `data/charts/`: the chart file, the picture it was read on, and the
 * table. The points are made in the application; the table is always written from the saved file, never from what a caller says.
 */
import {
  CHART_SUFFIX,
  chartTable,
  chartTablePath,
  isChartFile,
  parseChart,
  serializeChart,
  validateChart,
} from "@kinquiria/formats";
import { type DocumentService, revisionOf } from "./documents.js";
import { InvalidParams, MethodError } from "./errors.js";
import type { Methods } from "./methods.js";

const FOLDER = "data/charts";
/** The most the picture of a chart has. */
const MAX_PICTURE = 5 * 1024 * 1024;
const PNG = "data:image/png;base64,";
const PNG_START = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A name for files, of letters, digits and dashes: "Wang and Li 2022, Figure 5" is `wang-and-li-2022-figure-5`. */
export function chartStem(name: string): string {
  const stem = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return stem === "" ? "chart" : stem;
}

function pictureOf(dataUrl: string): Buffer {
  if (!dataUrl.startsWith(PNG)) throw new InvalidParams("picture: expected a PNG as a data URL");
  const bytes = Buffer.from(dataUrl.slice(PNG.length), "base64");
  if (!bytes.subarray(0, PNG_START.length).equals(PNG_START))
    throw new InvalidParams("picture: expected a PNG as a data URL");
  if (bytes.length > MAX_PICTURE) throw new MethodError("rejected", "the picture is too large");
  return bytes;
}

export function createCharts(documents: DocumentService) {
  const exists = (path: string) =>
    documents.read({ path }).then(
      () => true,
      (error: unknown) => {
        if (error instanceof MethodError && error.code === "not_found") return false;
        throw error;
      },
    );

  async function create({
    chart,
    name,
    picture,
  }: Methods["charts.create"]["params"]): Promise<Methods["charts.create"]["result"]> {
    const bytes = picture === undefined ? undefined : pictureOf(picture);
    const [problem] = validateChart(chart);
    if (problem !== undefined) throw new InvalidParams(`chart: ${problem}`);
    const base = chartStem(name);
    for (let number = 1; number < 1000; number++) {
      const stem = `${FOLDER}/${number === 1 ? base : `${base}-${number}`}`;
      const path = `${stem}${CHART_SUFFIX}`;
      const image = `${stem}.png`;
      // The three files have one name: a table that is there already is somebody's.
      if ((await exists(path)) || (await exists(chartTablePath(path)))) continue;
      try {
        if (bytes !== undefined) await documents.createBytes(image, bytes);
      } catch (error) {
        if (error instanceof MethodError && error.message === "already exists") continue;
        throw error;
      }
      const parsed = parseChart(JSON.stringify(chart));
      if ("problem" in parsed) throw new InvalidParams(`chart: ${parsed.problem}`);
      const whole =
        bytes === undefined ? parsed : { ...parsed, picture: { ...parsed.picture, path: image } };
      await documents.create({ path, text: serializeChart(whole) });
      return { path };
    }
    throw new MethodError("rejected", "there are too many charts of that name");
  }

  async function table({
    path,
    replace,
  }: Methods["charts.table"]["params"]): Promise<Methods["charts.table"]["result"]> {
    if (!isChartFile(path)) throw new InvalidParams("path: expected a chart file");
    const read = await documents.read({ path });
    const text =
      read.content !== undefined && "text" in read.content ? read.content.text : undefined;
    const chart = text === undefined ? { problem: "it cannot be read" } : parseChart(text);
    if ("problem" in chart) throw new MethodError("rejected", `the chart: ${chart.problem}`);
    const made = chartTable(chart);
    if ("problem" in made)
      throw new MethodError("rejected", `the axis ${made.axis} cannot be read: ${made.problem}`);
    const target = chartTablePath(path);
    const rows = chart.series.reduce((sum, series) => sum + series.points.length, 0);
    const revision = revisionOf(Buffer.from(made.csv));
    if (await exists(target)) {
      const now = (await documents.read({ path: target })).revision;
      if (now !== revision) {
        if (now !== chart.table && replace !== true) return { path: target, rows, changed: true };
        await documents.write({ path: target, text: made.csv, baseRevision: now });
      }
    } else await documents.create({ path: target, text: made.csv });
    if (chart.table !== revision)
      await documents.write({
        path,
        text: serializeChart({ ...chart, table: revision }),
        baseRevision: read.revision,
      });
    return { path: target, rows };
  }

  return { create, table };
}
