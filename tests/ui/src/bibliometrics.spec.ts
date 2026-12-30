import { readFile } from "node:fs/promises";
import { mkdirSync } from "node:fs";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import { expect, type Download, type Page } from "@playwright/test";
import { openApp, test, watch, type LibraryApp } from "./library-app.ts";
import { onlyTitles } from "./library-parity.ts";

/* The Bibliometrics page of library-bibliometrics.html: three views of one selection, its filters, and what the dock says. */

type Summary = Methods["project.bibliometrics"]["result"];
const summary = (app: LibraryApp, params: object = {}) => app.call("project.bibliometrics", params) as Promise<Summary>;
const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Bibliometrics" });
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });
const note = (page: Page) => page.locator("#scope-note");
const works = (count: number) => `${count} ${count === 1 ? "work" : "works"} from`;
async function text(download: Promise<Download>): Promise<{ name: string; text: string }> {
  const file = await download;
  return { name: file.suggestedFilename(), text: await readFile(await file.path(), "utf8") };
}
/** Chooses a row of a chart's "…"; `under` is the row whose submenu holds it. */
async function chart(page: Page, title: string, name: string, under?: string): Promise<void> {
  await page.getByRole("button", { name: `More for ${title}`, exact: true }).click();
  if (under !== undefined) await page.getByRole("menuitem", { name: under, exact: true }).click();
  await page.getByRole("menuitem", { name, exact: true }).or(page.getByRole("menuitemcheckbox", { name, exact: true })).click();
}
/** Thirteen of everything: more than a ranking shows at first. */
async function many(page: Page): Promise<void> {
  await page.route("**/rpc", async (route) => {
    if (route.request().postDataJSON().method !== "project.bibliometrics") return route.fallback();
    const response = await route.fetch();
    const body = await response.json();
    for (const key of ["byVenue", "byKeyword", "byAuthor", "byInstitution", "byCountry"])
      body.result[key] = {
        ...body.result[key],
        rows: Array.from({ length: 13 }, (_, i) => ({ key: `${key}-${i}`, label: `${key} number ${i}`, count: 13 - i })),
      };
    await route.fulfill({ response, json: body });
  });
}

test("the page counts every library of the project, whichever library is open, and names them", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  const { selectedWorks } = await summary(app);
  await openApp(page, app);
  const side = page.getByRole("complementary", { name: "Library side panel" });
  await side.getByRole("treeitem", { name: /^Lab shared/ }).click();
  await page.getByRole("tab", { name: "Bibliometrics", exact: true }).click();
  await expect(page).toHaveURL(/#\/library\/bibliometrics$/);
  await expect(note(page)).toHaveText(`${works(selectedWorks)} Thesis and Lab shared.`);
  // It is asked once and kept: coming back asks nothing again.
  let asked = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/rpc") && request.postDataJSON()?.method === "project.bibliometrics") asked++;
  });
  await page.getByRole("tab", { name: "References", exact: true }).click();
  await page.getByRole("tab", { name: "Bibliometrics", exact: true }).click();
  await expect(note(page)).toContainText(works(selectedWorks));
  expect(asked).toBe(0);
  expect(seen.errors).toEqual([]);
  expect(seen.forbidden).toEqual([]);
});

test("a filter counts again, its number is on the button, and Clear filters brings every work back", async ({ page, app }) => {
  const all = await summary(app);
  const kind = all.choices.workKinds[0] ?? "";
  const some = await summary(app, { workKind: kind });
  await openApp(page, app, "#/library/bibliometrics");
  await expect(note(page)).toContainText(works(all.selectedWorks));
  await toolbar(page).getByRole("button", { name: "Filters", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Filters" });
  await panel.getByRole("combobox", { name: "Kind" }).selectOption(kind);
  await expect(note(page)).toContainText(works(some.selectedWorks));
  await expect(toolbar(page).getByRole("button", { name: "Filters · 1", exact: true })).toBeVisible();
  // A period has both its years.
  const period = panel.getByRole("combobox", { name: "Period" });
  await period.selectOption({ index: 1 });
  const [from = 0, to = 0] = ((await period.locator("option:checked").textContent()) ?? "").split("–").map(Number);
  expect(to - from).toBe(4);
  const both = await summary(app, { workKind: kind, yearFrom: from, yearTo: to });
  await expect(note(page)).toContainText(works(both.selectedWorks));
  await panel.getByRole("button", { name: "Clear filters" }).click();
  await expect(note(page)).toContainText(works(all.selectedWorks));
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(toolbar(page).getByRole("button", { name: "Filters", exact: true })).toBeFocused();
});

test("a ranking shows five and then all; what is pressed opens its works in the dock, and a work leads to References", async ({ page, app }) => {
  const { byVenue } = await summary(app);
  const venue = byVenue.rows[0];
  if (venue === undefined) throw new Error("the fixture has no venue");
  await openApp(page, app, "#/library/bibliometrics");
  const venues = page.getByRole("article", { name: "Venues" });
  await venues.getByRole("option", { name: new RegExp(`^\\d+ ${venue.label ?? venue.key} \\d+ works?$`) }).click();
  await expect(dock(page).getByRole("heading", { level: 2, name: venue.label ?? venue.key })).toBeVisible();
  await expect(dock(page).getByText(`${venue.count} ${venue.count === 1 ? "work" : "works"} of this selection`)).toBeVisible();
  const work = dock(page).locator(".lb-works .rank-link").first();
  const title = (await work.textContent()) ?? "";
  await work.click();
  await expect(dock(page).getByRole("heading", { level: 2, name: title })).toBeVisible();
  // The way back is the name of what was pressed before.
  await dock(page).getByRole("button", { name: venue.label ?? venue.key, exact: true }).click();
  await expect(dock(page).getByRole("heading", { level: 2, name: venue.label ?? venue.key })).toBeVisible();
  await dock(page).getByRole("button", { name: title, exact: true }).click();
  await dock(page).getByRole("button", { name: "Open in References" }).click();
  await expect(page).toHaveURL(/#\/library(\?|$)/);
  await expect(dock(page).getByRole("heading", { level: 2, name: title })).toBeVisible();
});

test("two authors are said to be one person from the dock: they count as one, and apart again", async ({ page, app }) => {
  const people = async () => (await summary(app)).byAuthor.rows;
  const before = (await people()).length;
  await openApp(page, app, "#/library/bibliometrics");
  const authors = page.getByRole("article", { name: "Authors" });
  await authors.getByRole("option", { name: / Alan Turing / }).click();
  await dock(page).getByRole("button", { name: "Same person as…" }).click();
  const asked = page.getByRole("dialog", { name: "Who else is Alan Turing?" });
  const choice = asked.getByRole("combobox", { name: "The same person as" });
  await expect(choice).toBeFocused();
  await expect(asked.getByRole("button", { name: "Count as one" })).toBeDisabled();
  await choice.selectOption({ index: 1 });
  await asked.getByRole("button", { name: "Count as one" }).click();
  await expect(asked).toBeHidden();
  await expect(dock(page).getByText(/^Counted as one person: /)).toBeVisible();
  await expect.poll(async () => (await people()).length).toBe(before - 1);
  await dock(page).getByRole("button", { name: "Count them apart" }).click();
  await expect(dock(page).getByText(/^Counted as one person: /)).toHaveCount(0);
  await expect.poll(async () => (await people()).length).toBe(before);
});

test("Show all opens the whole ranking and closes it again", async ({ page, app }) => {
  await many(page);
  await openApp(page, app, "#/library/bibliometrics");
  const venues = page.getByRole("article", { name: "Venues" });
  await expect(venues.getByRole("option", { name: / byVenue number 4 / })).toBeVisible();
  await expect(venues.getByRole("option", { name: / byVenue number 5 / })).toHaveCount(0);
  await venues.getByRole("button", { name: "Show all 13" }).click();
  await expect(venues.getByRole("option", { name: / byVenue number 12 / })).toBeVisible();
  await venues.getByRole("button", { name: "Show the first 5" }).click();
  await expect(venues.getByRole("option", { name: / byVenue number 12 / })).toHaveCount(0);
});

test("a chart opens over the page and Escape puts it back, with the focus on its menu", async ({ page, app }) => {
  await openApp(page, app, "#/library/bibliometrics");
  const block = page.getByRole("article", { name: "Publications per year" });
  await expect(block).toBeVisible();
  await chart(page, "Publications per year", "Expand");
  await expect(block).toHaveClass(/is-full/);
  await expect(page.getByRole("article", { name: "Venues" })).toBeHidden();
  await expect(page.getByRole("complementary", { name: "Library side panel" })).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("article", { name: "Venues" })).toBeVisible();
  await expect(page.getByRole("button", { name: "More for Publications per year" })).toBeFocused();
});

test("a chart shows its numbers and is saved as CSV, SVG, PNG and PDF, with its caption in the file", async ({ page, app }) => {
  const { byYear } = await summary(app);
  await openApp(page, app, "#/library/bibliometrics");
  const name = "Publications per year";
  await expect(page.getByRole("article", { name })).toBeVisible();
  await chart(page, name, "Show the numbers");
  for (const row of byYear.rows)
    await expect(page.locator("#production-numbers").getByRole("row", { name: new RegExp(`^${row.key} ${row.count}$`) })).toBeVisible();
  await page.keyboard.press("Escape");
  const save = async (kind: string) => {
    const download = page.waitForEvent("download");
    await chart(page, name, kind, "Export");
    return text(download);
  };
  const csv = await save("Data as CSV");
  expect(csv.name).toBe("publications-per-year.csv");
  expect(csv.text).toContain("# Publications per year. ");
  for (const row of byYear.rows) expect(csv.text).toContain(`"${row.key}","${row.count}"`);
  const svg = await save("SVG");
  expect(svg.name).toBe("publications-per-year.svg");
  expect(svg.text).toMatch(/^<svg[\s\S]*Publications per year/);
  expect((await save("PNG")).text.slice(1, 4)).toBe("PNG");
  expect((await save("PDF")).text.slice(0, 5)).toBe("%PDF-");
});

test("the countries are a map, and a list when it is asked for", async ({ page, app }) => {
  await many(page);
  await openApp(page, app, "#/library/bibliometrics");
  const block = page.getByRole("article", { name: "Countries", exact: true });
  await expect(block.locator(".country-shapes path")).toHaveCount(177);
  await chart(page, "Countries", "Show as a list");
  await expect(block.locator(".country-shapes path")).toHaveCount(0);
  await expect(block.getByRole("option", { name: / byCountry number 0 / })).toBeVisible();
  await chart(page, "Countries", "Show as a map");
  await expect(block.locator(".country-shapes path")).toHaveCount(177);
});

test("a network: its kind and its limits change it, a dot opens in the dock, the keys move it, and VOSviewer can read it", async ({ page, app }) => {
  await openApp(page, app, "#/library/bibliometrics");
  await toolbar(page).getByRole("button", { name: "Networks" }).click();
  await page.getByRole("combobox", { name: "Network" }).selectOption("keyword-cooccurrence");
  const expected = (await app.call("project.network", { kind: "keyword-cooccurrence", minOccurrences: 1, minLinkStrength: 0, displayLimit: 20 })) as Methods["project.network"]["result"];
  await expect(page.locator("#network-count")).toHaveText(`${expected.network.items.length} and ${expected.network.links.length}`);
  const drawing = page.getByRole("group", { name: /^Network\. Plus and minus zoom/ });
  const dot = drawing.getByRole("button").first();
  const label = ((await dot.getAttribute("aria-label")) ?? "").split(",")[0] ?? "";
  await dot.focus();
  await page.keyboard.press("Enter");
  await expect(dock(page).getByRole("heading", { level: 2, name: label })).toBeVisible();
  await expect(dock(page).getByRole("heading", { name: /^Linked to \d+$/ })).toBeVisible();
  await drawing.focus();
  const at = () => drawing.locator("svg > g").getAttribute("transform");
  const rest = await at();
  await page.keyboard.press("+");
  await page.keyboard.press("ArrowRight");
  expect(await at()).not.toBe(rest);
  await page.getByRole("button", { name: "Fit" }).click();
  expect(await at()).toBe(rest);
  // The limits.
  await page.getByRole("button", { name: "Options", exact: true }).click();
  const options = page.getByRole("dialog", { name: "Network options" });
  await expect(options.getByRole("combobox", { name: "Between" })).toBeDisabled();
  await options.getByRole("combobox", { name: "Seen at least" }).selectOption("5");
  const less = (await app.call("project.network", { kind: "keyword-cooccurrence", minOccurrences: 5 })) as Methods["project.network"]["result"];
  await expect(page.locator("#network-count")).toHaveText(`${less.network.items.length} and ${less.network.links.length}`);
  await options.getByRole("combobox", { name: "Seen at least" }).selectOption("1");
  await expect(page.locator("#network-count")).toHaveText(`${expected.network.items.length} and ${expected.network.links.length}`);
  await page.keyboard.press("Escape");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "More for the network" }).click();
  await page.getByRole("menuitem", { name: "Export", exact: true }).click();
  await page.getByRole("menuitem", { name: "VOSviewer" }).click();
  const file = await text(download);
  expect(file.name).toBe("network.vosviewer.json");
  expect(JSON.parse(file.text).network.items).toHaveLength(expected.network.items.length);
});

test("the terms of titles and abstracts make a network; its colours and its density change the drawing, and its seed can be read", async ({ page, app }) => {
  await openApp(page, app, "#/library/bibliometrics");
  await toolbar(page).getByRole("button", { name: "Networks" }).click();
  await page.getByRole("combobox", { name: "Network" }).selectOption("Terms in titles and abstracts");
  const terms = (await app.call("project.network", { kind: "term-cooccurrence", minOccurrences: 1, minLinkStrength: 0, displayLimit: 20 })) as Methods["project.network"]["result"];
  await expect(page.locator("#network-count")).toHaveText(`${terms.network.items.length} and ${terms.network.links.length}`);
  const drawing = page.getByRole("group", { name: /^Network\. Plus and minus zoom/ });
  const dot = drawing.getByRole("button").first();
  const label = ((await dot.getAttribute("aria-label")) ?? "").split(",")[0] ?? "";
  await dot.focus();
  await page.keyboard.press("Enter");
  const used = (await app.call("project.bibliometrics.works", { dimension: "term", key: label })) as Methods["project.bibliometrics.works"]["result"];
  await expect(dock(page).getByRole("heading", { level: 2, name: label })).toBeVisible();
  await expect(dock(page).getByText(`${used.total} ${used.total === 1 ? "work" : "works"} of this selection`)).toBeVisible();
  const legend = page.locator("#network-legend");
  await expect(legend.getByText("Group 1", { exact: true })).toBeVisible();
  await page.getByText("How it was made", { exact: true }).click();
  await expect(page.locator("#network-technical")).toContainText(/\d+, found with seed 1\. The same data and seed give the same groups\./);
  await page.getByRole("button", { name: "Options", exact: true }).click();
  const options = page.getByRole("dialog", { name: "Network options" });
  await options.getByRole("combobox", { name: "Colour" }).selectOption("By mean year");
  await expect(legend).toContainText(/\d{4}/);
  await options.getByRole("combobox", { name: "Colour" }).selectOption("By citations");
  await expect(legend).toContainText("Not known");
  await options.getByRole("combobox", { name: "Show" }).selectOption("Density");
  await expect(drawing.locator(".lb-heat").first()).toBeVisible();
  await expect(drawing.locator(".network-edge")).toHaveCount(0);
});

test("What is missing says what is known of the works, and its button opens Complete in References", async ({ page, app }) => {
  const { coverage } = await summary(app);
  await openApp(page, app, "#/library/bibliometrics");
  await toolbar(page).getByRole("button", { name: "What is missing" }).click();
  const year = coverage.find((row) => row.key === "year");
  await expect(page.getByRole("row", { name: `Year ${year?.counted} of ${year?.denominator} ${year?.missing}` })).toBeVisible();
  await page.getByRole("link", { name: "Complete this library…" }).click();
  await expect(page).toHaveURL(/#\/library$/);
  await expect(page.getByRole("dialog", { name: /^Complete/ })).toBeVisible();
});

test("Export the works saves every work of the selection, and says why when it cannot", async ({ page, app }) => {
  const { selectedWorks } = await summary(app);
  await openApp(page, app, "#/library/bibliometrics");
  await expect(note(page)).toContainText(works(selectedWorks));
  const exportWorks = async () => {
    await toolbar(page).getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "Export the works" }).click();
  };
  const download = page.waitForEvent("download");
  await exportWorks();
  const file = await text(download);
  expect(file.name).toBe("works.csv");
  expect(file.text.trim().split("\n")).toHaveLength(selectedWorks + 2);
  await page.route("**/rpc", (route) => {
    const { id, method } = route.request().postDataJSON();
    if (method !== "project.bibliometrics.works") return route.fallback();
    return route.fulfill({ json: { id, ok: false, error: { code: "rejected", message: "The works cannot be read." } } });
  });
  await exportWorks();
  await expect(page.getByRole("alert")).toContainText("The works cannot be read.");
});

test("a slow answer shows a loading bar, and a library that is not there is named", async ({ page, app }) => {
  let answer: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route("**/rpc", async (route) => {
    if (route.request().postDataJSON().method !== "project.bibliometrics") return route.fallback();
    const response = await route.fetch();
    const body = await response.json();
    body.result.omittedLibraries = [{ libraryId: "thesis", reason: "unavailable" }];
    await held;
    await route.fulfill({ response, json: body });
  });
  await openApp(page, app, "#/library/bibliometrics");
  const bar = page.getByRole("progressbar", { name: "Loading bibliometrics" });
  await expect(bar).toBeVisible();
  answer();
  await expect(bar).toHaveCount(0);
  await expect(note(page)).toContainText("Thesis could not be read.");
});

const shoot = async (page: Page, name: string) => {
  const folder = process.env.PARITY_SHOTS;
  if (folder === undefined) return;
  mkdirSync(folder, { recursive: true });
  await page.screenshot({ path: `${folder}/${name}-${test.info().project.name}.png` });
};

test("a chart with nothing to draw says what the works lack, and opens what completes them", async ({ page, app }) => {
  const { selectedWorks } = await summary(app);
  await onlyTitles(page, { kinds: false });
  await openApp(page, app, "#/library/bibliometrics");
  const charts = page.getByRole("region", { name: "Charts" });
  for (const [title, why, never] of [
    ["Publications per year", `None of these ${selectedWorks} works has a year.`],
    ["Most-cited works", "None of these works has a citation count."],
    ["Countries", "It is not known where the authors of these works work.", "nothing completes it"],
    ["Kinds of work", "The kind of these works is not known."],
    ["Venues", "None of these works has a venue."],
    ["Keywords", "None of these works has a keyword.", "nothing completes it"],
    ["Authors", "None of these works has an author."],
    ["Institutions", "It is not known where the authors of these works work.", "nothing completes it"],
  ] as const) {
    const block = charts.getByRole("article", { name: title, exact: true });
    await expect(block.locator(".dashboard-empty p"), title).toHaveText(why);
    await expect(block.getByRole("link", { name: "Complete this library…" }), title).toHaveCount(never === undefined ? 1 : 0);
  }
  // The icon of the button keeps its size inside the chart, whose own picture fills the block.
  expect((await charts.locator("#production-chart .btn svg").boundingBox())?.width).toBeLessThan(20);
  await shoot(page, "bibliometrics-unknown-app");

  await toolbar(page).getByRole("button", { name: "Networks" }).click();
  const network = page.locator("#net-chart");
  const kind = page.locator("#network-kind");
  for (const [choice, why] of [
    ["cocitation", "It is not known what these works cite."],
    ["coauthorship", "None of these works has an author."],
    ["keyword-cooccurrence", "None of these works has a keyword."],
    ["term-cooccurrence", "None of these works has a title or an abstract."],
  ] as const) {
    await kind.selectOption(choice);
    await expect(network.locator(".dashboard-empty p"), choice).toHaveText(why);
    // Completing a library asks for its authors and its abstracts, never for its keywords or for what a work cites.
    await expect(network.getByRole("link", { name: "Complete this library…" }), choice).toHaveCount(/author|abstract/.test(why) ? 1 : 0);
  }
  expect((await network.locator(".btn svg").boundingBox())?.width).toBeLessThan(20);
  await network.getByRole("link", { name: "Complete this library…" }).click();
  await expect(page.getByRole("dialog", { name: /^Complete/ })).toBeVisible();
});

test("filters that leave no work say so, and one button takes them away", async ({ page, app }) => {
  await page.route("**/rpc", async (route) => {
    const { method, params } = route.request().postDataJSON();
    if (method !== "project.bibliometrics" || params.workKind === undefined) return route.fallback();
    // A kind that no work has any more, chosen when it still had some.
    await route.continue({ postData: JSON.stringify({ ...route.request().postDataJSON(), params: { ...params, workKind: "dataset" } }) });
  });
  await openApp(page, app, "#/library/bibliometrics");
  await page.locator("#scope-filter").getByRole("button").or(page.getByRole("button", { name: "Filters", exact: true })).first().click();
  await page.locator("#scope-kind").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Filters · 1", exact: true }).click();
  const charts = page.getByRole("region", { name: "Bibliometrics", exact: true });
  await expect(charts.getByRole("heading", { name: "No work matches these filters" })).toBeVisible();
  // It is said once, and not by every chart.
  await expect(charts.locator(".dashboard-empty")).toHaveCount(0);
  await charts.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.locator("#production-chart svg")).toBeVisible();
});
