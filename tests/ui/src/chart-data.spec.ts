import { modelServer } from "../../../packages/workbench-server/src/test-model-server.ts";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { LYING_BOX_AXES, lyingBoxesPicture, lyingBoxMiddle, LYING_AXES, lyingEnd, lyingPicture, lyingTop, BOX_AXES, BOXES, boxesPicture, boxMiddle, boxTop, COUNTS, HISTOGRAM_AXES, histogramPicture, BAND, bandHalf, bandLine, bandPicture, SOILS, TERNARY_AXES, ternaryAt, ternaryPicture, TRIANGLE, GAIN, POLAR_AXES, POLAR_CENTRE, polarAt, polarPicture, LIFE, MAP_AXES, mapPicture, STACK, STACKED_AXES, stackedPicture, BAR_AXES, BARS, barsPicture, barTop, CHART_PATH, chartPicture, FIT, px, py, scannedPdf, SERIES, TOUGHENED, writeChart, X, Y } from "./chart-fixture.ts";
import { drag, HAND, overBox } from "./chart-parity.ts";
import { openFiles } from "./files-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/** The data behind a chart (ADR-0082): what a person does from the figure of a paper to the table, and with the hands alone. */

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const picture = (page: Page) => page.locator(".cd-pic");
const saved = (app: LibraryApp, path = CHART_PATH) => JSON.parse(readFileSync(join(app.fixture.projectDir, path), "utf8"));
const TABLE = CHART_PATH.replace(".chart.json", ".csv");
const table = (app: LibraryApp, path = TABLE) =>
  readFileSync(join(app.fixture.projectDir, path), "utf8").trim().split("\n").map((row) => row.split(","));
/** A place of the picture on the screen. */
async function at(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const box = (await picture(page).boundingBox())!;
  return { x: box.x + (x * box.width) / 660, y: box.y + (y * box.height) / 440 };
}
const click = async (page: Page, x: number, y: number) => {
  const place = await at(page, x, y);
  await page.mouse.click(place.x, place.y);
};

/** One page with a chart drawn on it, its numbers printed as text: a logarithmic axis and a linear one. */
const POINTS = [[2000, 450], [8000, 400], [30_000, 352], [120_000, 300], [600_000, 248], [3_000_000, 205]] as const;
function chartDrawing(points: readonly (readonly [number, number])[]): string {
  const X0 = (v: number) => 90 + ((Math.log10(v) - 3) / 4) * 400;
  const Y0 = (v: number) => 420 + ((v - 100) / 400) * 260;
  const out: string[] = ["0.8 w 0 0 0 RG 90 420 400 260 re S"];
  const text = (x: number, y: number, words: string, size = 9, turn = "1 0 0 1") => out.push(`BT /F1 ${size} Tf ${turn} ${x} ${y} Tm (${words}) Tj ET`);
  for (let p = 3; p < 8; p++) {
    const x = X0(10 ** p);
    out.push(`${x} 420 m ${x} 416 l S`);
    text(x - 8, 404, "10");
    text(x + 2.2, 408, String(p), 6);
  }
  for (const v of [100, 200, 300, 400, 500]) {
    out.push(`90 ${Y0(v)} m 86 ${Y0(v)} l S`);
    text(66, Y0(v) - 3, String(v));
  }
  text(240, 388, "Cycles to failure");
  text(58, 500, "Stress amplitude \\(MPa\\)", 9, "0 1 -1 0");
  const [r, k] = [3.2, 0.5523 * 3.2];
  for (const [n, s] of points) {
    const [x, y] = [X0(n), Y0(s)];
    out.push(`0.12 0.35 0.75 rg ${x + r} ${y} m ${x + r} ${y + k} ${x + k} ${y + r} ${x} ${y + r} c ${x - k} ${y + r} ${x - r} ${y + k} ${x - r} ${y} c ${x - r} ${y - k} ${x - k} ${y - r} ${x} ${y - r} c ${x + k} ${y - r} ${x + r} ${y - k} ${x + r} ${y} c f 0 g`);
  }
  return out.join("\n");
}
function chartPdf(drawing = chartDrawing(POINTS)): Buffer {
  const content = `${drawing}\nBT /F1 16 Tf 1 0 0 1 72 740 Tm (Fatigue of toughened laminates) Tj ET`;
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
    `<</Length ${content.length}>>stream\n${content}\nendstream`,
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
  ];
  let pdf = "%PDF-1.4\n";
  const places = objects.map((object, i) => {
    const place = pdf.length;
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return place;
  });
  const start = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${places.map((place) => `${String(place).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`;
  return Buffer.from(pdf, "latin1");
}

test("from a figure of a paper to its table: the axes are read from the page, and every value is within its uncertainty", async ({ page, app }) => {
  mkdirSync(join(app.fixture.projectDir, "papers"), { recursive: true });
  writeFileSync(join(app.fixture.projectDir, "papers/chart.pdf"), chartPdf());
  await openApp(page, app, `#/reader?path=${encodeURIComponent("papers/chart.pdf")}`);
  await page.locator(".rd-page canvas").first().waitFor();
  await button(page, "Figure").first().click();
  const sheet = (await page.locator(".rd-page").first().boundingBox())!;
  const place = (x: number, y: number) => ({ x: sheet.x + (x * sheet.width) / 595, y: sheet.y + ((842 - y) * sheet.height) / 842 });
  const [from, to] = [place(44, 692), place(504, 380)];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await page.locator("#rd-figure").getByRole("button", { name: "Extract…" }).click();
  await page.getByRole("menuitem", { name: "Extract data from the chart…" }).click();
  await picture(page).waitFor();
  await expect(page.getByText("Read from the numbers printed beside the axes.")).toBeVisible();
  await expect(page.getByLabel("Value at x2")).toHaveValue("10^7");
  await expect(page.getByLabel("Value at y1")).toHaveValue("100");
  await expect(page.getByLabel("Name and unit").first()).toHaveValue("Cycles to failure");
  await button(page, "Next: series").click();
  // The chart is a drawing of the PDF: its marks are there already, at the places the drawing gives them.
  await expect(page.getByText("so its marks were taken from the drawing")).toBeVisible();
  await expect(page.getByRole("button", { name: /6 points/ })).toBeVisible();
  await button(page, "Next: data").click();
  await button(page, "Save as CSV").click();
  await button(page, "Open the table").waitFor();
  const name = (await page.locator(".cd-line-note b").textContent())!;
  const [head, ...rows] = table(app, name);
  expect(head).toEqual(["series", "x", "y", "x_uncertainty", "y_uncertainty", "estimated_from"]);
  expect(rows).toHaveLength(POINTS.length);
  rows.forEach(([, x, y, dx, dy], i) => {
    const [cycles, stress] = POINTS[i]!;
    expect(Math.abs(Number(x) - cycles), `x of point ${i}`).toBeLessThanOrEqual(Number(dx));
    expect(Math.abs(Number(y) - stress), `y of point ${i}`).toBeLessThanOrEqual(Number(dy));
  });
  // It opens as the table it is, and its columns are what the axes are called.
  await button(page, "Open the table").click();
  await expect(page.getByRole("grid")).toBeVisible();
  const columns = page.locator("#fx-columns");
  await columns.locator("summary").click();
  await expect(columns.locator("dl")).toContainText("Cycles to failure");
  await page.getByRole("tab", { name: /\.chart\.json/ }).click();
  await button(page, "Use in a notebook").click();
  await button(page, "Open in Analysis").click();
  await expect(page.getByRole("tab", { name: /\.ipynb/ })).toBeVisible();
});

test("in a PDF, the list of commands extracts data: it asks for the figure first, and then opens what was asked for", async ({ page, app }) => {
  mkdirSync(join(app.fixture.projectDir, "papers"), { recursive: true });
  writeFileSync(join(app.fixture.projectDir, "papers/chart.pdf"), chartPdf());
  await openApp(page, app, `#/reader?path=${encodeURIComponent("papers/chart.pdf")}`);
  await page.locator(".rd-page canvas").first().waitFor();
  const command = async () => {
    await page.keyboard.press("Control+Shift+p");
    await page.getByRole("option", { name: /^Extract data from the chart/ }).click();
  };
  await command();
  await expect(page.locator("#rd-notice")).toContainText("Click it on the page, or draw a box around it.");
  const sheet = (await page.locator(".rd-page").first().boundingBox())!;
  const place = (x: number, y: number) => ({ x: sheet.x + (x * sheet.width) / 595, y: sheet.y + ((842 - y) * sheet.height) / 842 });
  const [from, to] = [place(44, 692), place(504, 380)];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator("#rd-notice")).not.toContainText("Click it on the page");
  await command();
  await picture(page).waitFor();
});

test("a chart on a scanned page, with no text and with grain: its area is marked, two values of each axis are said, and its marks are found", async ({ page, app }) => {
  mkdirSync(join(app.fixture.projectDir, "papers"), { recursive: true });
  writeFileSync(join(app.fixture.projectDir, "papers/scan.pdf"), scannedPdf(chartPicture()));
  await openApp(page, app, `#/reader?path=${encodeURIComponent("papers/scan.pdf")}`);
  await expect(page.locator("#rd-notice")).toContainText("This PDF is a scan");
  await page.locator(".rd-page canvas").first().waitFor();
  await button(page, "Figure").first().click();
  const sheet = (await page.locator(".rd-page").first().boundingBox())!;
  const place = (x: number, y: number) => ({ x: sheet.x + (x * sheet.width) / 595, y: sheet.y + ((842 - y) * sheet.height) / 842 });
  const [from, to] = [place(50, 730), place(545, 400)];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await page.locator("#rd-figure").getByRole("button", { name: "Extract…" }).click();
  await page.getByRole("menuitem", { name: "Extract data from the chart…" }).click();
  await expect(page.getByText("No numbers could be read in this picture.")).toBeVisible();
  await page.getByLabel("Scale").first().selectOption({ label: "Logarithmic" });
  for (const { at } of [...X.known, ...Y.known]) await click(page, ...at!);
  for (const [i, { value }] of X.known.entries()) await page.getByLabel(`Value at x${i + 1}`).fill(value);
  for (const [i, { value }] of Y.known.entries()) await page.getByLabel(`Value at y${i + 1}`).fill(value);
  await button(page, "Next: series").click();
  await page.getByRole("group", { name: "Colours of the picture" }).getByRole("button").first().click();
  await button(page, "Find").click();
  await expect(page.getByRole("status").filter({ hasText: "marks found" })).toBeVisible();
  await button(page, "Next: data").click();
  await button(page, "Save as CSV").click();
  await button(page, "Open the table").waitFor();
  const [, ...rows] = table(app, (await page.locator(".cd-line-note b").textContent())!);
  const near = TOUGHENED.filter(([n, s]) => rows.some(([, x, y]) => Math.abs(Math.log10(Number(x) / n)) < 0.03 && Math.abs(Number(y) - s) < 4));
  expect(near.length).toBeGreaterThanOrEqual(TOUGHENED.length - 2);
});

test("a figure with two charts: one is chosen and read by itself, and then the other one", async ({ page, app }) => {
  mkdirSync(join(app.fixture.projectDir, "papers"), { recursive: true });
  const other = POINTS.slice(0, 5).map(([n, s]) => [n, s - 60] as const);
  const half = (x: number, points: typeof other) => `q 0.55 0 0 0.55 ${x} 200 cm\n${chartDrawing(points)}\nQ`;
  writeFileSync(join(app.fixture.projectDir, "papers/two.pdf"), chartPdf(`${half(0, [...POINTS])}\n${half(265, other)}`));
  await openApp(page, app, `#/reader?path=${encodeURIComponent("papers/two.pdf")}`);
  await page.locator(".rd-page canvas").first().waitFor();
  await button(page, "Figure").first().click();
  const sheet = (await page.locator(".rd-page").first().boundingBox())!;
  const place = (x: number, y: number) => ({ x: sheet.x + (x * sheet.width) / 595, y: sheet.y + ((842 - y) * sheet.height) / 842 });
  const [from, to] = [place(20, 585), place(548, 406)];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await page.locator("#rd-figure").getByRole("button", { name: "Extract…" }).click();
  await page.getByRole("menuitem", { name: "Extract data from the chart…" }).click();
  const chosen = (name: string) => page.locator(".cd-row").filter({ hasText: name });
  await expect(page.getByRole("heading", { name: "Which chart of the figure?" })).toBeVisible();
  await expect(button(page, "Next: axes")).toBeDisabled();
  // A click on the picture takes the chart that is there.
  const whole = (await picture(page).boundingBox())!;
  await page.mouse.click(whole.x + whole.width * 0.75, whole.y + whole.height * 0.4);
  await expect(chosen("Chart 2")).toContainText("this one");
  await button(page, "Next: axes").click();
  await expect(page.getByLabel("Value at x2")).toHaveValue("10^7");
  await expect(page.getByLabel("Value at y1")).toHaveValue("100");
  await button(page, "Next: series").click();
  await expect(page.getByRole("button", { name: /5 points/ })).toBeVisible();
  await button(page, "Next: data").click();
  await button(page, "Save as CSV").click();
  await button(page, "Open the table").waitFor();
  const [, ...rows] = table(app, (await page.locator(".cd-line-note b").textContent())!);
  rows.forEach(([, x, y, dx, dy], i) => {
    expect(Math.abs(Number(x) - other[i]![0]), `x of point ${i}`).toBeLessThanOrEqual(Number(dx));
    expect(Math.abs(Number(y) - other[i]![1]), `y of point ${i}`).toBeLessThanOrEqual(Number(dy));
  });
  await button(page, "More for this chart").click();
  await page.getByRole("menuitem", { name: "Another chart of this figure" }).click();
  await expect(chosen("Chart 2")).toContainText("read");
  await expect(chosen("Chart 1")).toContainText("not read");
  await chosen("Chart 1").click();
  await button(page, "Next: axes").click();
  await expect(page.getByRole("tab", { name: /-2\.chart\.json/ })).toHaveAttribute("aria-selected", "true");
  await button(page, "Next: series").click();
  await expect(page.getByRole("button", { name: /6 points/ })).toBeVisible();
});

test("by hand: the axes are put and typed, a point is added, moved by a pixel, taken back and deleted", async ({ page, app }) => {
  writeChart(app, { series: SERIES(0, 0), x: { ...X, known: [] }, y: { ...Y, known: [] } });
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  await expect(button(page, "Next: series")).toBeDisabled();
  await click(page, 90, 380);
  await click(page, 618, 380);
  await click(page, 90, 380);
  await click(page, 90, 40);
  for (const [name, value] of [["x1", "10³"], ["x2", "1e7"], ["y1", "100"], ["y2", "500"]] as const) await page.getByLabel(`Value at ${name}`).fill(value);
  await button(page, "Next: series").click();
  const [n, s] = TOUGHENED[4]!;
  await click(page, px(n), py(s));
  await expect(page.getByRole("button", { name: /Toughened T1 1 point/ })).toBeVisible();
  const where = page.locator(".cd-where");
  const before = await where.textContent();
  await picture(page).focus();
  await page.keyboard.press("ArrowUp");
  await expect(where).not.toHaveText(before!);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(page.getByRole("button", { name: /Toughened T1 none yet/ })).toBeVisible();
  await page.keyboard.press("Control+Shift+z");
  await expect(page.getByRole("button", { name: /Toughened T1 1 point/ })).toBeVisible();
  await button(page, "Next: data").click();
  await button(page, "Save as CSV").click();
  await button(page, "Open the table").waitFor();
  const [, x, y, dx, dy] = table(app)[1]!;
  expect(Math.abs(Number(x) - n)).toBeLessThanOrEqual(Number(dx));
  expect(Math.abs(Number(y) - s)).toBeLessThanOrEqual(Number(dy));
  expect(saved(app).series[0].points[0].made).toBe("hand");
  await page.getByRole("group", { name: "Steps" }).getByRole("button", { name: "Series" }).click();
  await button(page, "Delete points and lines").click();
  await click(page, px(n), py(s));
  await expect(page.getByRole("button", { name: /Toughened T1 none yet/ })).toBeVisible();
});

test("points that touch are added one by one, and a press on a point takes it", async ({ page, app }) => {
  writeChart(app, { series: SERIES(0, 0) });
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  await page.getByRole("group", { name: "Steps" }).getByRole("button", { name: "Series" }).click();
  await button(page, "Add points").click();
  const place = await at(page, 300, 200);
  await page.mouse.click(place.x, place.y);
  await page.mouse.click(place.x + 6, place.y);
  await expect(page.getByRole("button", { name: /Toughened T1 2 points/ })).toBeVisible();
  await page.mouse.click(place.x + 1, place.y);
  await expect(page.getByRole("button", { name: /Toughened T1 2 points/ })).toBeVisible();
});

test("a point's menu moves it to another series and marks it as hard to read, and the table says so", async ({ page, app }) => {
  writeChart(app);
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  await page.getByRole("group", { name: "Steps" }).getByRole("button", { name: "Series" }).click();
  await button(page, "Move points and lines").click();
  const place = await at(page, px(TOUGHENED[2]![0]), py(TOUGHENED[2]![1]));
  await page.mouse.click(place.x, place.y, { button: "right" });
  await page.getByRole("menuitemcheckbox", { name: "Hard to read" }).click();
  await page.mouse.click(place.x, place.y, { button: "right" });
  await page.getByRole("menuitem", { name: "Move to series" }).hover();
  await page.getByRole("menuitem", { name: "Baseline" }).click();
  await expect(page.getByRole("button", { name: /Baseline 13 points/ })).toBeVisible();
  await page.keyboard.press("Control+s");
  await expect.poll(() => existsSync(join(app.fixture.projectDir, TABLE))).toBe(true);
  expect(table(app).filter((row) => row[0] === "Baseline" && row[5] === "yes")).toHaveLength(1);
});

test("into the manuscript: the table goes before the references, says what figure it was read from, and is one kept thing", async ({ page, app }) => {
  writeChart(app);
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  await button(page, "Save as CSV").click();
  await page.getByRole("link", { name: "Put in the manuscript…" }).click();
  const window = page.getByRole("dialog", { name: "Insert a table" });
  await expect(window.getByRole("option", { selected: true })).toContainText("Figure 5, Wang and Li 2022");
  await window.getByRole("button", { name: "Insert", exact: true }).click();
  await expect(window).toBeHidden();
  await expect(page.locator(".view-lines")).toContainText("read from Figure 5 of Wang and Li 2022");
  await page.keyboard.press("Control+s");
  const list = (await app.call("manuscript.list", {})) as { main?: string; files: { path: string }[] };
  const path = join(app.fixture.projectDir, list.main ?? list.files[0]!.path);
  await expect.poll(() => readFileSync(path, "utf8")).toContain("\\kqtable{R-");
  const text = readFileSync(path, "utf8");
  expect(text.indexOf("\\begin{document}")).toBeLessThan(text.indexOf("\\kqtable{R-"));
  expect(text.indexOf("\\kqtable{R-")).toBeLessThan(text.indexOf("\\end{document}"));
  expect(text).toMatch(/\\caption\{\\kqcaption\{R-[0-9a-f]{8}\}, read from Figure 5 of Wang and Li 2022\}/);
  // The same table again is the same thing, and the window does not come back by itself.
  await page.getByRole("tab", { name: /chart\.json/ }).click();
  await page.getByRole("tab", { name: /\.tex/ }).click();
  await expect(window).toBeHidden();
  const { tables } = (await app.call("manuscript.references", { type: "table" })) as { tables: { estimate?: object }[] };
  expect(tables.filter((one) => one.estimate !== undefined)).toHaveLength(1);
});

test("a table that somebody changed is left as it is until the person says so", async ({ page, app }) => {
  writeChart(app);
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  await button(page, "Save as CSV").click();
  await button(page, "Open the table").waitFor();
  appendFileSync(join(app.fixture.projectDir, TABLE), "mine,1,2,,,by hand\n");
  await page.getByRole("group", { name: "Steps" }).getByRole("button", { name: "Series" }).click();
  await page.getByLabel("Name of the series").fill("Toughened");
  await button(page, "Next: data").click();
  await button(page, "Save as CSV").click();
  await expect(page.getByText(/was changed by somebody after it was written/)).toBeVisible();
  expect(readFileSync(join(app.fixture.projectDir, TABLE), "utf8")).toContain("mine,1,2");
  await button(page, "Write it over the changed table").click();
  await button(page, "Open the table").waitFor();
  expect(readFileSync(join(app.fixture.projectDir, TABLE), "utf8")).not.toContain("mine,1,2");
});

test("what is taken back after the table was written is written too, also when another file was looked at meanwhile", async ({ page, app }) => {
  writeChart(app);
  writeFileSync(join(app.fixture.projectDir, "other.md"), "# Other\n");
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  const save = async () => {
    await button(page, "Save as CSV").click();
    await button(page, "Open the table").waitFor();
  };
  await save();
  const rows = table(app).length;
  const steps = page.getByRole("group", { name: "Steps" });
  await steps.getByRole("button", { name: "Series" }).click();
  await button(page, "Delete points and lines").click();
  const [n, s] = TOUGHENED[4]!;
  await click(page, px(n), py(s));
  await button(page, "Next: data").click();
  await save();
  expect(table(app)).toHaveLength(rows - 1);

  await openFiles(page, "other.md");
  await openFiles(page, CHART_PATH);
  await picture(page).focus();
  await page.keyboard.press("Control+z");
  await save();
  await expect(page.getByText(/was changed by somebody after it was written/)).toHaveCount(0);
  expect(table(app)).toHaveLength(rows);
});

test("an image of the project becomes a chart from its menu", async ({ page, app }) => {
  mkdirSync(join(app.fixture.projectDir, "figures"), { recursive: true });
  writeFileSync(join(app.fixture.projectDir, "figures/plot.png"), chartPicture());
  await openApp(page, app, "#/files");
  await openFiles(page, "figures/plot.png");
  await button(page, "More for this file").click();
  await page.getByRole("menuitem", { name: "Extract data from the chart…" }).click();
  await expect(page.getByText("No numbers could be read in this picture.")).toBeVisible();
  expect(saved(app, "data/charts/plot.chart.json").picture).toMatchObject({ width: 660, height: 440 });
});

test("the agent says what a chart shows after a person sees what is sent, and nothing is used until they say so", async ({ page, app }) => {
  const said = {
    kind: "points",
    shows: "Points, with a fitted line",
    x: { label: "Cycles to failure", scale: "log10", from: "10^3", to: "10^7" },
    y: { label: "Stress amplitude (MPa)", scale: "linear", from: "100", to: "500" },
    series: ["Toughened T1", "Baseline"],
  };
  const server = await modelServer(() => JSON.stringify(said));
  try {
    const none = { label: "", scale: "linear", known: [] };
    writeChart(app, { x: none, y: none, series: [{ name: "Series 1", axis: "y", points: [] }] });
    await openApp(page, app, "#/files");
    await openFiles(page, CHART_PATH);
    const ask = button(page, "Ask the agent what it shows");
    await expect(button(page, "Next: series")).toBeVisible();
    await expect(ask, "with no model set up nobody is offered").toHaveCount(0);

    await app.call("providers.connect", { id: "ollama", authMethod: "local", baseUrl: server.baseUrl });
    await app.call("routing.set", { scope: "user", kind: "conversation", model: { provider: "ollama", id: "see", family: "see" } });
    // It appears without opening the page again.
    await ask.click();
    const question = page.getByRole("dialog", { name: /^Send this picture to .+\?$/ });
    await expect(question.getByRole("img", { name: "The picture that would be sent" })).toBeVisible();
    await expect(question.getByRole("button", { name: "Don’t send" })).toBeFocused();
    await question.getByRole("button", { name: "Don’t send" }).click();
    expect(server.asked, "nothing is sent until the person says so").toHaveLength(0);

    await ask.click();
    await question.getByRole("button", { name: "Send the picture" }).click();
    const card = page.getByRole("region", { name: "What the agent reads" });
    await expect(card).toContainText("Cycles to failure, logarithmic, 10^3 to 10^7", { timeout: 20_000 });
    expect(server.asked).toHaveLength(1);
    expect(server.asked[0]!.text).toContain("data:image/png;base64,");
    expect(server.asked[0]!.text, "the paper is not named").not.toContain("Wang");
    await expect(page.getByLabel("Name and unit").first()).toHaveValue("");

    await card.getByRole("button", { name: "Use it" }).click();
    await expect(page.getByLabel("Name and unit").first()).toHaveValue("Cycles to failure");
    await expect(page.getByLabel("Value at x2")).toHaveValue("10^7");
    await expect(button(page, "Next: series"), "the values still have to be placed").toBeDisabled();
    for (const [x, y] of [[px(1e3), 380], [px(1e7), 380], [90, py(100)], [90, py(500)]] as const) await click(page, x, y);
    await button(page, "Next: series").click();
    await expect(page.getByRole("button", { name: /Baseline none yet/ })).toBeVisible();
    await page.keyboard.press("Control+s");
    await expect.poll(() => saved(app).reading?.state).toBe("used");
    expect(saved(app).reading.by).toBe("see");
  } finally {
    await server.close();
  }
});

/* ---------- Drawn by the person, and tightened (ADR-0082, amendment of 2026-12-25) ---------- */

const EMPTY = { label: "", scale: "linear", known: [] };
const save = async (page: Page) => {
  await button(page, "Next: data").click();
  await button(page, "Save as CSV").click();
  await button(page, "Open the table").waitFor();
};

test("an axis is drawn in one drag, and its two values are typed after", async ({ page, app }) => {
  writeChart(app, { series: SERIES(0, 0), x: { ...EMPTY, scale: "log10" }, y: EMPTY });
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  await picture(page).waitFor();
  await drag(page, [90, 380], [618, 380]);
  await expect(page.locator(".cd-where")).toHaveText("Drag along the vertical axis");
  // Shift draws it straight up, although the hand is not.
  await page.keyboard.down("Shift");
  await drag(page, [90, 380], [97, 40]);
  await page.keyboard.up("Shift");
  for (const [tag, value] of [["x1", "1000"], ["x2", "10000000"], ["y1", "100"], ["y2", "500"]] as const) await page.getByLabel(`Value at ${tag}`).fill(value);
  await button(page, "Next: series").click();
  await click(page, px(1e5), py(300));
  await save(page);
  const [, [, x, y, dx, dy]] = table(app) as [string[], [string, string, string, string, string]];
  expect(Math.abs(Number(x) - 1e5)).toBeLessThanOrEqual(Number(dx));
  expect(Math.abs(Number(y) - 300)).toBeLessThanOrEqual(Number(dy));
  expect(saved(app).y.known[1].at[0]).toBeCloseTo(saved(app).y.known[0].at[0], 1);
});

test("a curve drawn by eye goes to the line under it, becomes its function, and goes back to what was drawn", async ({ page, app }) => {
  writeChart(app, { series: SERIES(0, 0) }, chartPicture(true));
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  await button(page, "Next: series").click();
  await page.locator(".cd-pic").focus();
  await page.keyboard.press("c");
  for (const place of HAND) await click(page, ...place);
  await expect(page.getByRole("button", { name: /5 corners/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /20 points/ })).toBeVisible();
  await button(page, "Tighten to the drawing").click();
  await expect(page.getByText(/It moved by \d+ pixels on average/)).toBeVisible();
  await page.getByLabel("Turn it into").selectOption({ label: "A function" });
  // Its axes are one logarithmic and one linear: the function that is straight there is offered first.
  await expect(page.getByLabel("Function", { exact: true })).toHaveValue("logarithmic");
  await page.getByLabel("Function", { exact: true }).selectOption({ label: "Power law" });
  await page.evaluate(() => Object.assign(navigator.clipboard, { writeText: async (text: string) => void ((window as unknown as { copied: string }).copied = text) }));
  await button(page, "Copy as Python").click();
  const copied = await page.evaluate(() => (window as unknown as { copied: string }).copied);
  const [, a, b] = /^y = ([\d.]+) \* x \*\* \((-[\d.]+)\)$/.exec(copied) ?? [];
  // The authors' line is 790 N^-0.098.
  for (const cycles of [3e3, 1e5, 4e6]) expect(Math.abs(Number(a) * cycles ** Number(b) - FIT(cycles)), copied).toBeLessThan(2.5);
  await page.getByLabel("Turn it into").selectOption({ label: "Points along it" });
  await save(page);
  const rows = table(app).slice(1);
  expect(rows).toHaveLength(20);
  for (const [, x, y, , dy] of rows) expect(Math.abs(Number(y) - FIT(Number(x))), `${x}`).toBeLessThanOrEqual(Math.max(2, Number(dy)));
  await page.getByRole("group", { name: "Steps" }).getByRole("button", { name: "Series" }).click();
  await button(page, "Back to my drawing").click();
  await expect(button(page, "Tighten to the drawing")).toBeVisible();
  await expect.poll(() => page.locator(".cd-drawn").count()).toBe(1);
  // The line goes with its points.
  await page.keyboard.press("d");
  await button(page, "Delete points and lines").click();
  const [first, second] = [HAND[0]!, HAND[1]!];
  await click(page, (first[0] + second[0]) / 2, (first[1] + second[1]) / 2);
  await expect(page.locator(".cd-drawn")).toHaveCount(0);
  await expect(page.getByText("none yet").first()).toBeVisible();
});

test("one bar is drawn and the ones like it are found, and an error bar is dragged from its end", async ({ page, app }) => {
  writeChart(app, BAR_AXES, barsPicture());
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  await button(page, "Next: series").click();
  await button(page, "Draw a bar").click();
  await expect(button(page, "Find the ones like these")).toBeDisabled();
  await drag(page, [141, 379], [185, barTop(BARS[0][1])]);
  await button(page, "Find the ones like these").click();
  await expect(page.getByText("2 points found.")).toBeVisible();
  await expect(page.getByRole("button", { name: /3 bars/ })).toBeVisible();
  await drag(page, [163, barTop(168)], [163, barTop(178)]);
  await save(page);
  const [head, ...rows] = table(app);
  const at = (name: string) => head!.indexOf(name);
  BARS.forEach(([name, value], i) => {
    const row = rows[i]!;
    expect(row[at("x")]).toBe(name);
    expect(Math.abs(Number(row[at("y")]) - value), name).toBeLessThanOrEqual(Number(row[at("y_uncertainty")]));
  });
  expect(Number(rows[0]![at("y_high")])).toBeCloseTo(178, -1);
  expect(Number(rows[0]![at("y_low")])).toBeCloseTo(158, -1);
});

test("bars that lie on their side are read as those that stand: one is drawn, the others are found, and each has its name and its value", async ({ page, app }) => {
  // As a chart that nobody has said how it lies: names down the side are only offered once it is said.
  const { lying: _, ...standing } = LYING_AXES;
  writeChart(app, { ...standing, y: { label: "Environment", scale: "linear", known: [] } }, lyingPicture());
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  await expect(button(page, "Second vertical axis")).toBeVisible();
  await page.getByLabel("The bars lie on their side").check();
  await expect(button(page, "Second vertical axis")).toHaveCount(0);
  const down = page.getByRole("region", { name: "Vertical axis" });
  await down.getByLabel("Scale").selectOption({ label: "Categories" });
  for (const [i, [name]] of BARS.entries()) {
    await down.getByRole("button", { name: "Add a known value" }).click();
    await click(page, 90, lyingTop(i) + 40);
    await down.getByRole("textbox", { name: /^Value at/ }).last().fill(name);
  }
  await button(page, "Next: series").click();
  await button(page, "Draw a bar").click();
  await drag(page, [91, lyingTop(0) + 1], [lyingEnd(168), lyingTop(0) + 37]);
  await button(page, "Find the ones like these").click();
  await expect(page.getByText("2 points found.")).toBeVisible();
  await drag(page, [lyingEnd(168), lyingTop(0) + 19], [lyingEnd(178), lyingTop(0) + 19]);
  await save(page);
  const [head, ...rows] = table(app);
  const at = (name: string) => head!.indexOf(name);
  expect(rows).toHaveLength(3);
  BARS.forEach(([name, value], i) => {
    const row = rows[i]!;
    expect(row[at("x")]).toBe(name);
    expect(Math.abs(Number(row[at("y")]) - value), name).toBeLessThanOrEqual(Number(row[at("y_uncertainty")]));
  });
  expect(Number(rows[0]![at("y_high")])).toBeCloseTo(178, -1);
  expect(Number(rows[0]![at("y_low")])).toBeCloseTo(158, -1);
});

test("the bars of a histogram are found with the values each one counts between, also two of one height side by side", async ({ page, app }) => {
  writeChart(app, { ...HISTOGRAM_AXES, kind: "bars" }, histogramPicture());
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  await page.getByLabel("Kind of chart", { exact: true }).last().selectOption({ label: "Histogram" });
  await button(page, "Next: series").click();
  await button(page, "rgb(0 114 178)").click();
  await button(page, "Find").click();
  // One height side by side: they are cut in two, and the place is said to be looked at.
  await expect(page.getByRole("status").filter({ hasText: "8 points found" })).toBeVisible();
  await expect(page.locator(".cd-unsure")).toHaveCount(1);
  await save(page);
  const [head, ...rows] = table(app);
  const at = (name: string) => head!.indexOf(name);
  expect(rows).toHaveLength(COUNTS.length);
  COUNTS.forEach((count, i) => {
    const row = rows[i]!;
    expect(Math.abs(Number(row[at("y")]) - count)).toBeLessThanOrEqual(Number(row[at("y_uncertainty")]));
    expect(Math.abs(Number(row[at("x_low")]) - i * 25)).toBeLessThanOrEqual(Number(row[at("x_uncertainty")]));
    expect(Math.abs(Number(row[at("x_high")]) - (i + 1) * 25)).toBeLessThanOrEqual(Number(row[at("x_uncertainty")]));
  });
});

test("the pieces of stacked bars are found by their colour, each worth what it measures", async ({ page, app }) => {
  writeChart(app, { ...STACKED_AXES, kind: "bars" }, stackedPicture());
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  await page.getByLabel("Kind of chart", { exact: true }).last().selectOption({ label: "Stacked bars" });
  await button(page, "Next: series").click();
  for (const name of ["Fibre", "Resin"]) {
    await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
    await button(page, "Find").click();
    await expect(page.getByRole("status").filter({ hasText: "3 points found" })).toBeVisible();
  }
  await save(page);
  const [head, ...rows] = table(app);
  const at = (name: string) => head!.indexOf(name);
  expect(rows).toHaveLength(6);
  STACK.forEach(([name, a, b], i) => {
    for (const [k, value, from] of [[0, a, 0], [1, b, a]] as const) {
      const row = rows[k * STACK.length + i]!;
      expect(row[at("x")]).toBe(name);
      expect(Math.abs(Number(row[at("y")]) - value), name).toBeLessThanOrEqual(Number(row[at("y_uncertainty")]));
      expect(Math.abs(Number(row[at("y_from")]) - from), name).toBeLessThanOrEqual(1);
    }
  });
  // A piece with a single end is said, and has no value until it is drawn.
  await page.getByRole("group", { name: "Steps" }).getByRole("button", { name: "Series", exact: true }).click();
  await button(page, "Add points").click();
  await page.locator(".cd-pic").click({ position: { x: 60, y: 60 } });
  await expect(page.getByText("One piece has only one end")).toBeVisible();
});

test("a map of colour is read by its scale: the values are placed on the bar, and each cell has the one of its colour", async ({ page, app }) => {
  const { c: _, ...axes } = MAP_AXES;
  writeChart(app, { ...axes, kind: "points" }, mapPicture());
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  await page.getByLabel("Kind of chart", { exact: true }).last().selectOption({ label: "Colour map" });
  await expect(button(page, "Next: series")).toBeDisabled();
  const place = async ([x, y]: [number, number]) => {
    const box = (await page.locator(".cd-pic").boundingBox())!;
    await page.mouse.click(box.x + (x * box.width) / 660, box.y + (y * box.height) / 440);
  };
  // Beside the bar there are no colours, and it is said.
  await place([600, 280]);
  await place([600, 120]);
  await page.getByLabel("Value at c1").fill("50");
  await page.getByLabel("Value at c2").fill("150");
  await expect(page.getByText("There are no colours there: its values are not on the bar.")).toBeVisible();
  await button(page, "Place c1 again").click();
  await place([540, 280]);
  await button(page, "Place c2 again").click();
  await place([540, 120]);
  await button(page, "Next: series").click();
  await expect(page.getByRole("group", { name: "Tool" }).getByRole("button")).toHaveCount(3);
  await expect(page.getByLabel("Columns", { exact: true })).toHaveValue("5");
  await expect(page.getByLabel("Rows", { exact: true })).toHaveValue("4");
  await button(page, "Read the cells").click();
  await expect(page.getByRole("status").filter({ hasText: "20 points found" })).toBeVisible();
  // A place on the paper has no value: it is said, and the table leaves it empty.
  await button(page, "Add points").click();
  await place([620, 400]);
  await expect(page.getByText("One place has a colour that is not on the scale")).toBeVisible();
  await save(page);
  const [head, ...rows] = table(app);
  const at = (name: string) => head!.indexOf(name);
  expect(rows).toHaveLength(21);
  expect(rows.at(-1)![at("z")]).toBe("");
  for (const row of rows.slice(0, 20)) {
    const [i, j] = [Math.round(Number(row[at("x")]) / 5) - 1, Math.round((80 - Number(row[at("y")])) / 20)];
    expect(Math.abs(Number(row[at("z")]) - LIFE[j]![i]!), `${i} ${j}`).toBeLessThanOrEqual(Number(row[at("z_uncertainty")]));
  }
});

test("a polar chart is read about its centre: what is placed says the angles, and each mark has its angle and its distance", async ({ page, app }) => {
  const { centre: _, ...axes } = POLAR_AXES;
  const none = (axis: { label: string; scale: string }) => ({ ...axis, known: [] });
  writeChart(app, { ...axes, kind: "points", x: none(axes.x), y: none(axes.y) }, polarPicture());
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  await page.getByLabel("Kind of chart", { exact: true }).last().selectOption({ label: "Polar" });
  const place = async ([x, y]: [number, number]) => {
    const box = (await page.locator(".cd-pic").boundingBox())!;
    await page.mouse.click(box.x + (x * box.width) / 660, box.y + (y * box.height) / 440);
  };
  // The centre, then two angles and two distances, one after the other.
  await expect(page.getByText("Click the centre of the chart")).toBeVisible();
  for (const at of [POLAR_CENTRE, polarAt(0, 10), polarAt(180, 10), polarAt(45, 5), polarAt(45, 10)]) await place(at);
  for (const [name, value] of [["x1", "0"], ["x2", "180"], ["y1", "5"], ["y2", "10"]] as const) await page.getByLabel(`Value at ${name}`).fill(value);
  await expect(page.getByText("These angles are opposite")).toBeVisible();
  await button(page, "Place x2 again").click();
  await place(polarAt(90, 10));
  await page.getByLabel("Value at x2").fill("90");
  await button(page, "Next: series").click();
  await expect(page.getByRole("group", { name: "Tool" }).getByRole("button")).toHaveCount(3);
  await button(page, "Find").click();
  await expect(page.getByRole("status").filter({ hasText: "12 marks found" })).toBeVisible();
  await save(page);
  const [head, ...rows] = table(app);
  const at = (name: string) => head!.indexOf(name);
  expect(rows).toHaveLength(12);
  GAIN.forEach(([angle, r]) => {
    const row = rows.find((one) => Math.abs(((Number(one[at("x")]) - angle + 540) % 360) - 180) < 5)!;
    expect(Math.abs(Number(row[at("y")]) - r), `${angle}`).toBeLessThanOrEqual(Number(row[at("y_uncertainty")]));
  });
});

test("a ternary chart is read from its three corners, and each point has its three components", async ({ page, app }) => {
  const { c: _, ...axes } = TERNARY_AXES;
  writeChart(app, { ...axes, kind: "points", x: { ...axes.x, known: [] }, y: { ...axes.y, known: [] } }, ternaryPicture());
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  await page.getByLabel("Kind of chart", { exact: true }).last().selectOption({ label: "Ternary" });
  await expect(page.getByText("Click the corner where this component is all there is")).toBeVisible();
  for (const [x, y] of TRIANGLE) {
    const box = (await page.locator(".cd-pic").boundingBox())!;
    await page.mouse.click(box.x + (x * box.width) / 660, box.y + (y * box.height) / 440);
  }
  await page.getByLabel("Value at c1").fill("1");
  await expect(page.getByText("The three components have to say the same amount")).toBeVisible();
  await page.getByLabel("Value at c1").fill("100");
  await button(page, "Next: series").click();
  await button(page, "Find").click();
  await expect(page.getByRole("status").filter({ hasText: "8 marks found" })).toBeVisible();
  await save(page);
  const [head, ...rows] = table(app);
  const at = (name: string) => head!.indexOf(name);
  expect(rows).toHaveLength(SOILS.length);
  for (const [a, b] of SOILS) {
    const row = rows.find((one) => Math.hypot(Number(one[at("x")]) - a, Number(one[at("y")]) - b) < 3)!;
    expect(row, `${a}, ${b} at ${ternaryAt(a, b)}`).toBeDefined();
    expect(Math.abs(Number(row[at("z")]) - (100 - a - b))).toBeLessThanOrEqual(2 * Number(row[at("z_uncertainty")]));
  }
});

test("a band of one colour gives its two edges as the ends of the bars, and the line inside it", async ({ page, app }) => {
  const [one] = SERIES(0, 0);
  writeChart(app, { x: { ...POLAR_AXES.x, known: [{ at: [90, 380], value: "0" }, { at: [618, 380], value: "528" }] }, series: [{ ...one, colour: BAND }] }, bandPicture());
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  await page.getByRole("group", { name: "Steps" }).getByRole("button", { name: "Series", exact: true }).click();
  await page.getByLabel("Look for").selectOption({ label: "A band of one colour" });
  await button(page, "Find").click();
  await expect(page.getByRole("status").filter({ hasText: "points found" })).toBeVisible();
  await save(page);
  const [head, ...rows] = table(app);
  const at = (name: string) => head!.indexOf(name);
  const stress = (y: number) => 100 + (380 - y) / 0.85;
  expect(rows.length).toBeGreaterThan(40);
  for (const row of rows) {
    const x = Number(row[at("x")]) + 90;
    for (const [name, y] of [["y", bandLine(x)], ["y_low", bandLine(x) + bandHalf(x)], ["y_high", bandLine(x) - bandHalf(x)]] as const)
      expect(Math.abs(Number(row[at(name)]) - stress(y)), `${name} at ${x}`).toBeLessThanOrEqual(2.5);
  }
});

test("a box plot is read by drawing over its boxes, and a median that is not seen is left empty until it is put", async ({ page, app }) => {
  writeChart(app, { ...BOX_AXES, kind: "points" }, boxesPicture(1));
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  await page.getByLabel("Kind of chart", { exact: true }).last().selectOption({ label: "Box plot" });
  await button(page, "Next: series").click();
  for (const i of [0, 1, 2]) await drag(page, ...overBox(i));
  const missing = page.getByText("The median of one box is not seen");
  await expect(missing).toBeVisible();
  await expect(page.locator(".cd-unsure")).toHaveCount(1);
  await save(page);
  const [head, ...rows] = table(app);
  const at = (name: string) => head!.indexOf(name);
  expect(rows.map((row) => row[at("x")])).toEqual(["A", "B", "C"]);
  BOXES.forEach(([, low, q1, median, q3, high], i) => {
    const row = rows[i]!;
    for (const [name, value] of [["y_low", low], ["y_q1", q1], ["y_q3", q3], ["y_high", high]] as const)
      expect(Math.abs(Number(row[at(name)]) - value), `${name} of ${i}`).toBeLessThan(1);
    if (i === 1) expect(row[at("y")]).toBe("");
    else expect(Math.abs(Number(row[at("y")]) - median)).toBeLessThan(1);
  });
  // The person puts it: the mark goes from the middle of the box to where the median is.
  await page.getByRole("group", { name: "Steps" }).getByRole("button", { name: "Series", exact: true }).click();
  await button(page, "Move points and lines").click();
  const [, , q1, median, q3] = BOXES[1];
  await drag(page, [boxMiddle(1), boxTop((q1 + q3) / 2)], [boxMiddle(1), boxTop(median)]);
  await expect(missing).toHaveCount(0);
  await expect(page.locator(".cd-unsure")).toHaveCount(0);
});

test("a box plot on its side: each box is read on its lines, and its whiskers with it", async ({ page, app }) => {
  writeChart(app, LYING_BOX_AXES, lyingBoxesPicture());
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  await expect(page.getByLabel("The boxes lie on their side")).toBeChecked();
  await button(page, "Next: series").click();
  for (const [i, [, , q1, , q3]] of BOXES.entries())
    await drag(page, [lyingEnd(q1) - 4, lyingBoxMiddle(i) - 38], [lyingEnd(q3) + 4, lyingBoxMiddle(i) + 38]);
  await save(page);
  const [head, ...rows] = table(app);
  const at = (name: string) => head!.indexOf(name);
  BOXES.forEach(([name, ...of], i) => {
    const row = rows[i]!;
    expect(row[at("x")]).toBe(name);
    ["y_low", "y_q1", "y", "y_q3", "y_high"].forEach((column, k) =>
      expect(Math.abs(Number(row[at(column)]) - of[k]!), `${column} of ${name}`).toBeLessThan(1),
    );
  });
});

test("two places are measured in the values of the axes, and kept as a note without touching the data", async ({ page, app }) => {
  writeChart(app);
  await openApp(page, app, "#/files");
  await openFiles(page, CHART_PATH);
  await page.getByRole("group", { name: "Steps" }).getByRole("button", { name: "Series" }).click();
  await button(page, "Measure").click();
  await drag(page, [px(1e4), py(320)], [px(1e6), py(200)]);
  const facts = page.locator(".fx-facts");
  await expect(facts).toContainText("2 decades");
  await expect(facts).toContainText(/-?−?120.*MPa/);
  await expect(facts).toContainText(/60.*MPa for each decade/);
  await button(page, "Make a note").click();
  await expect(page.getByLabel("Note", { exact: true })).toHaveValue(/not the authors’ numbers/);
  await button(page, "Create note").click();
  await expect(page.getByText(/The note “.*” was made/)).toBeVisible();
  await expect(page.getByRole("tab", { name: /Unsaved changes/ })).toHaveCount(0);
});
