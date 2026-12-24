import type { Page } from "@playwright/test";
import { CHART_PATH, SERIES, writeChart, Y } from "./chart-fixture.ts";
import { button, openFiles } from "./files-parity.ts";
import type { LibraryApp } from "./library-app.ts";

/** The states of chart-data.html that the application reaches, and how a person reaches each of them (ADR-0082). */
interface ChartScreen {
  readonly screen: string;
  readonly mockup: "chart-data.html";
  readonly mockupHash: string;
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
const EMPTY = { label: "", scale: "linear", known: [] };
const none = SERIES(0, 0);

export const CHART_SCREENS: readonly ChartScreen[] = [
  state("axes", { series: none }),
  state("axes-empty", { series: none, x: EMPTY, y: EMPTY }),
  state("axes-off", { series: none, y: { ...Y, known: [...Y.known, { at: [90, 210], value: "350" }] } }),
  state("second-axis", { series: none, y2: { label: "Life ratio", scale: "linear", known: [{ at: [618, 380], value: "0" }, { at: [618, 40], value: "1.5" }] } }),
  state("straighten", { series: none }, (page) => button(page, "Straighten the picture").click()),
  state("kind-bars", {
    series: none,
    kind: "bars",
    errorBars: true,
    x: { label: "Environment", scale: "category", known: [["Dry", 188], ["Humid", 348], ["Salt", 508]].map(([value, x]) => ({ at: [x, 380], value })) },
    y: { label: "Mean life (kcycles)", scale: "linear", known: [{ at: [90, 380], value: "0" }, { at: [90, 60], value: "200" }] },
  }),
  state("by-hand", { series: SERIES(6, 0) }, (page) => step(page, "Series")),
  state("found", {}, async (page) => {
    await step(page, "Series");
    await button(page, "Find").click();
    await page.getByRole("status").filter({ hasText: "found" }).waitFor();
  }),
  state("data", {}),
  state("saved", {}, async (page) => {
    await button(page, "Save as CSV").click();
    await button(page, "Open the table").waitFor();
  }),
  state("menu-more", {}, (page) => button(page, "More for this chart").click()),
];
