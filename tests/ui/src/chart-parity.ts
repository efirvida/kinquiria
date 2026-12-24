import type { Page } from "@playwright/test";
import { CHART_PATH, SERIES, writeChart, Y } from "./chart-fixture.ts";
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
const state = (hash: string, chart: Record<string, unknown>, act: (page: Page) => Promise<void> = async () => {}): ChartScreen => ({
  screen: `files chart ${hash}`,
  mockup: "chart-data.html",
  mockupHash: `#${hash}`,
  prepare: async (_page, app) => writeChart(app, chart),
  open: async (page) => {
    await openFiles(page, CHART_PATH);
    await page.locator(".cd-pic").waitFor();
    await act(page);
  },
});
/** The person's model, which is never reached here. */
const withModel = (screen: ChartScreen, before: (page: Page) => Promise<void> = async () => {}): ChartScreen => ({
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

export const CHART_SCREENS: readonly ChartScreen[] = [
  state("axes", { series: none }),
  withModel(state("axes-empty", { series: none, x: EMPTY, y: EMPTY })),
  withModel(state("permission", { series: none, x: EMPTY, y: EMPTY }, async (page) => {
    await button(page, ASK).click();
    await page.getByRole("dialog").getByRole("img").waitFor();
  })),
  withModel(
    state("offline", { series: none, x: EMPTY, y: EMPTY }, async (page) => page.getByText("there is no network").waitFor()),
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
  withModel(state("by-hand", { series: SERIES(6, 0) }, (page) => step(page, "Series"))),
  withModel(state("drawn", { series: SERIES().map((one) => ({ ...one, points: one.points.map((point) => ({ ...point, made: "drawn" })) })) }, (page) => step(page, "Series"))),
  withModel(state("found", {}, async (page) => {
    await step(page, "Series");
    await button(page, "Find").click();
    await page.getByRole("status").filter({ hasText: "found" }).waitFor();
  })),
  state("data", {}),
  state("saved", {}, async (page) => {
    await button(page, "Save as CSV").click();
    await button(page, "Open the table").waitFor();
  }),
  state("menu-more", {}, (page) => button(page, "More for this chart").click()),
];
