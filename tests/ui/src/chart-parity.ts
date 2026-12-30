import type { Page } from "@playwright/test";
import { LYING_AXES, lyingEnd, lyingPicture, lyingTop, BOX_AXES, BOX_PLOT, BOXES, boxesPicture, boxMiddle, boxTop, BAR_AXES, barsPicture, BAND, bandPicture, TERNARY, TERNARY_AXES, ternaryPicture, POLAR, POLAR_AXES, polarPicture, LIFE, MAP, MAP_AXES, mapPicture, pieceTop, STACK, STACKED, STACKED_AXES, stackedPicture, HISTOGRAM, histogramPicture, barTop, CHART_PATH, chartPicture, FIT, px, py, SERIES, writeChart, Y } from "./chart-fixture.ts";
import { button, openFiles } from "./files-parity.ts";
import type { LibraryApp } from "./library-app.ts";

/** The states of chart-data.html that the application reaches, and how a person reaches each of them (ADR-0082). */
interface ChartScreen {
  readonly screen: string;
  readonly mockup: "chart-data.html";
  readonly mockupHash: string;
  /** The server has its own agent, and not one that replays a script: whether a model can be asked is what is shown. */
  readonly offline?: true;
  prepare(page: Page, app: LibraryApp): Promise<void>;
  open(page: Page): Promise<void>;
}
const step = (page: Page, name: string) => page.getByRole("group", { name: "Steps" }).getByRole("button", { name, exact: true }).click();
const state = (hash: string, chart: Record<string, unknown>, act: (page: Page) => Promise<void> = async () => {}, picture?: Buffer): ChartScreen => ({
  screen: `files chart ${hash}`,
  mockup: "chart-data.html",
  mockupHash: `#${hash}`,
  prepare: async (_page, app) => writeChart(app, chart, picture),
  open: async (page) => {
    await openFiles(page, CHART_PATH);
    await page.locator(".cd-pic").waitFor();
    await act(page);
  },
});
/** The person's model, which is never reached here. */
export const withModel = <T extends Pick<ChartScreen, "offline" | "prepare">>(screen: T, before: (page: Page) => Promise<void> = async () => {}): T => ({
  ...screen,
  offline: true,
  prepare: async (page, app) => {
    await screen.prepare(page, app);
    await app.call("providers.connect", { id: "anthropic", authMethod: "api_key", credential: { kind: "value", value: "offline-parity-fake-key" } });
    await app.call("routing.set", { scope: "user", kind: "conversation", model: { provider: "anthropic", id: "claude-haiku-5-5", family: "claude" } });
    await before(page);
  },
});
const ASK = "Ask the agent what it shows";
const EMPTY = { label: "", scale: "linear", known: [] };
const none = SERIES(0, 0);

/** Drags over the picture, in its pixels. */
export async function drag(page: Page, from: readonly [number, number], to: readonly [number, number]): Promise<void> {
  const box = (await page.locator(".cd-pic").boundingBox())!;
  const at = ([x, y]: readonly [number, number]) => [box.x + (x * box.width) / 660, box.y + (y * box.height) / 440] as const;
  await page.mouse.move(...at(from));
  await page.mouse.down();
  await page.mouse.move(...at(to), { steps: 6 });
  await page.mouse.up();
}
export async function press(page: Page, x: number, y: number): Promise<void> {
  const box = (await page.locator(".cd-pic").boundingBox())!;
  await page.mouse.click(box.x + (x * box.width) / 660, box.y + (y * box.height) / 440);
}
/** A box as a hand draws over it: some pixels from its corners. */
export const overBox = (i: number): [[number, number], [number, number]] => {
  const [, , q1, , q3] = BOXES[i]!;
  return [[boxMiddle(i) - 39, boxTop(q3) + 3], [boxMiddle(i) + 34, boxTop(q1) - 2]];
};
/** Five places along the line of the authors, each some pixels away from it, as a hand puts them. */
export const HAND = [9, -8, 8, -8, 9].map((off, i): [number, number] => {
  const cycles = 10 ** (3.4 + i * 0.82);
  return [px(cycles), py(FIT(cycles)) + off];
});
const drawCurve = async (page: Page) => {
  await step(page, "Series");
  await button(page, "Draw a curve").click();
  for (const place of HAND) await press(page, ...place);
};
const withLine = chartPicture(true);

export const CHART_SCREENS: readonly ChartScreen[] = [
  state("axes", { series: none }),
  withModel(state("axes-empty", { series: none, x: EMPTY, y: EMPTY })),
  withModel(state("permission", { series: none, x: EMPTY, y: EMPTY }, async (page) => {
    await button(page, ASK).click();
    await page.getByRole("dialog").getByRole("img").waitFor();
  })),
  withModel(
    state("offline", { series: none, x: EMPTY, y: EMPTY }, async (page) => page.getByText("The agent needs a model, and there is no network").waitFor()),
    async (page) => {
      await page.addInitScript(() => Object.defineProperty(navigator, "onLine", { get: () => false }));
    },
  ),
  state("suggested", {
    series: none,
    x: EMPTY,
    y: EMPTY,
    reading: {
      kind: "points",
      shows: "Points, with a fitted line",
      x: { label: "Cycles to failure", scale: "log10", from: "10³", to: "10⁷" },
      y: { label: "Stress amplitude (MPa)", scale: "linear", from: "100", to: "500" },
      series: ["Toughened T1", "Baseline"],
      by: "claude-haiku-5-5",
      state: "waiting",
    },
  }),
  state("axes-off", { series: none, y: { ...Y, known: [...Y.known, { at: [90, 210], value: "350" }] } }),
  state("second-axis", { series: none, y2: { label: "Life ratio", scale: "linear", known: [{ at: [618, 380], value: "0" }, { at: [618, 40], value: "1.5" }] } }),
  state("straighten", { series: none }, (page) => button(page, "Straighten the picture").click()),
  state(
    "panels",
    {
      series: none,
      figure: {
        picture: { path: CHART_PATH.replace(".chart.json", ".png"), width: 660, height: 440 },
        panels: [{ left: 22, top: 20, right: 640, bottom: 430 }, { left: 640, top: 20, right: 660, bottom: 430 }],
      },
    },
    (page) => page.locator(".cd-row").first().click(),
  ),
  state("kind-bars", {
    series: none,
    kind: "bars",
    errorBars: true,
    x: { label: "Environment", scale: "category", known: [["Dry", 188], ["Humid", 348], ["Salt", 508]].map(([value, x]) => ({ at: [x, 380], value })) },
    y: { label: "Mean life (kcycles)", scale: "linear", known: [{ at: [90, 380], value: "0" }, { at: [90, 60], value: "200" }] },
  }),
  state("kind-lying", { ...LYING_AXES, series: none, errorBars: true }, undefined, lyingPicture()),
  withModel(state("by-hand", { series: SERIES(6, 0) }, (page) => step(page, "Series"))),
  withModel(state("drawn", { series: SERIES().map((one) => ({ ...one, points: one.points.map((point) => ({ ...point, made: "drawn" })) })) }, (page) => step(page, "Series"))),
  withModel(state("found", {}, async (page) => {
    await step(page, "Series");
    await button(page, "Find").click();
    await page.getByRole("status").filter({ hasText: "found" }).waitFor();
  })),
  state("trace-axis", { series: none, y: EMPTY, x: { ...EMPTY, label: "Cycles to failure", scale: "log10" } }, async (page) => {
    await drag(page, [90, 380], [618, 380]);
    await page.getByLabel("Value at x1").fill("1000");
    await page.getByLabel("Value at x2").fill("10000000");
  }),
  withModel(state("draw-start", { series: none }, async (page) => {
    await step(page, "Series");
    await button(page, "Draw a curve").click();
  })),
  withModel(state("draw-line", { series: none }, drawCurve, withLine)),
  withModel(state("draw-snap", { series: none }, async (page) => {
    await drawCurve(page);
    await button(page, "Tighten to the drawing").click();
    await page.getByText("Tightened to the line under it.").waitFor();
  }, withLine)),
  state("draw-bar", BAR_AXES, async (page) => {
    await step(page, "Series");
    await button(page, "Draw a bar").click();
    await drag(page, [140, 380], [186, barTop(168)]);
    await drag(page, [300, 380], [346, barTop(139)]);
  }, barsPicture()),
  state("draw-lying", LYING_AXES, async (page) => {
    await step(page, "Series");
    await button(page, "Draw a bar").click();
    await drag(page, [90, lyingTop(0)], [lyingEnd(168), lyingTop(0) + 38]);
    await drag(page, [90, lyingTop(1)], [lyingEnd(139), lyingTop(1) + 38]);
  }, lyingPicture()),
  withModel(state("function", { series: SERIES(0, 12) }, async (page) => {
    await drawCurve(page);
    await button(page, "Tighten to the drawing").click();
    await page.getByLabel("Turn it into").selectOption({ label: "A function" });
    await page.getByLabel("Function", { exact: true }).selectOption({ label: "Power law" });
  }, withLine)),
  state("measure-start", {}, async (page) => {
    await step(page, "Series");
    await button(page, "Measure").click();
  }),
  state("measure", {}, async (page) => {
    await step(page, "Series");
    await button(page, "Measure").click();
    await drag(page, [px(1e4), py(FIT(1e4))], [px(1e6), py(FIT(1e6))]);
  }),
  state("data", {}),
  state("data-histogram", HISTOGRAM, async () => {}, histogramPicture()),
  state("data-boxes", BOX_PLOT, async () => {}, boxesPicture()),
  state("data-stacked", STACKED, async () => {}, stackedPicture()),
  state("draw-stacked", STACKED_AXES, async (page) => {
    await step(page, "Series");
    await button(page, "Draw a bar").click();
    for (const i of [0, 1]) await drag(page, [boxMiddle(i) - 36, 380], [boxMiddle(i) + 36, pieceTop(STACK[i]![1])]);
  }, stackedPicture()),
  state("kind-map", MAP_AXES, async (page) => {
    await step(page, "Axes");
  }, mapPicture()),
  withModel(state("read-map", MAP_AXES, async (page) => {
    await step(page, "Series");
    await button(page, "Read the cells").click();
    await page.getByText(`${LIFE.length * LIFE[0].length} points found.`).waitFor();
  }, mapPicture())),
  state("kind-polar", POLAR_AXES, (page) => step(page, "Axes"), polarPicture()),
  state("data-polar", POLAR, async () => {}, polarPicture()),
  state("kind-ternary", TERNARY_AXES, (page) => step(page, "Axes"), ternaryPicture()),
  state("data-ternary", TERNARY, async () => {}, ternaryPicture()),
  withModel(state("find-band", { series: SERIES(0, 0).map((one, i) => (i === 0 ? { ...one, colour: BAND } : one)) }, async (page) => {
    await step(page, "Series");
    await page.getByLabel("Look for").selectOption({ label: "A band of one colour" });
    await button(page, "Find").click();
    await page.getByRole("status").filter({ hasText: "points found" }).waitFor();
  }, bandPicture())),
  state("data-map", MAP, async () => {}, mapPicture()),
  state("draw-box", BOX_AXES, async (page) => {
    await step(page, "Series");
    for (const i of [0, 1]) await drag(page, ...overBox(i));
  }, boxesPicture()),
  state("saved", {}, async (page) => {
    await button(page, "Save as CSV").click();
    await button(page, "Open the table").waitFor();
  }),
  state("menu-more", {}, (page) => button(page, "More for this chart").click()),
];
