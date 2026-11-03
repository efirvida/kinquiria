import { readFile } from "node:fs/promises";
import { admitImport, ingestBibtex, loadLibraryState } from "../../../packages/library/dist/index.js";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import { expect, type Page } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

async function box(page: Page, id: string) {
  return page.locator(`#${id}-panel`).evaluate(element => {
    const { x, y, width, height, bottom } = element.getBoundingClientRect();
    return { x, y, width, height, bottom };
  });
}

test("Analytical cards stack independently with unequal content heights", async ({ page, app }, info) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.addInitScript(theme => localStorage.setItem("gs-theme", theme), info.project.name);
  // Change public RPC content, not CSS heights: long real-looking labels wrap naturally.
  await page.route("**/rpc", async route => {
    if (route.request().postDataJSON().method !== "project.bibliometrics") return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    body.result.byKind.rows = Array.from({ length: 30 }, (_, i) => ({ key: `Research output category ${i + 1}`, count: 1 }));
    body.result.byAuthor.rows = Array.from({ length: 5 }, (_, i) => ({ key: `author-${i}`, label: `Author ${i + 1}: ` + "Long recorded author affiliation and research collaboration name ".repeat(12), count: 1 }));
    body.result.byInstitution.rows = [{ key: "institution", label: "University of Westbrook", count: 1 }];
    await route.fulfill({ response, json: body });
  });
  await openApp(page, app, "#/library/bibliometrics");
  await expect(page.locator("#types-list li")).toHaveCount(10);
  await page.locator("#types-panel").getByRole("button", { name: "Show all", exact: true }).click();
  await expect(page.locator("#types-list li")).toHaveCount(30);
  await page.evaluate(() => document.fonts.ready);
  const production = await box(page, "production"), types = await box(page, "types"), venues = await box(page, "venues");
  expect(types.height).toBeGreaterThan(production.height + 100);
  expect(venues.x).toBeCloseTo(production.x, 0);
  expect(venues.y - production.bottom).toBeCloseTo(12, 0);
  expect(venues.y).toBeLessThan(types.bottom);
  const authors = await box(page, "authors"), institutions = await box(page, "institutions"), countries = await box(page, "countries");
  expect(authors.height).toBeGreaterThan(institutions.height + 100);
  expect(countries.x).toBeCloseTo(institutions.x, 0);
  expect(countries.y - institutions.bottom).toBeCloseTo(12, 0);
  expect(institutions.y - authors.bottom).toBeCloseTo(12, 0);
});

test("Global right column continues after types without waiting for year and venues", async ({ page, app }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.route("**/rpc", async route => {
    if (route.request().postDataJSON().method !== "project.bibliometrics") return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    body.result.byVenue.rows = Array.from({ length: 30 }, (_, i) => ({ key: `Research venue ${i}`, count: 1 }));
    await route.fulfill({ response, json: body });
  });
  await openApp(page, app, "#/library/bibliometrics");
  await expect(page.locator("#venues-list li")).toHaveCount(10);
  await page.locator("#venues-panel").getByRole("button", { name: "Show all", exact: true }).click();
  await expect(page.locator("#venues-list li")).toHaveCount(30);
  await page.evaluate(() => document.fonts.ready);
  const types = await box(page, "types"), authors = await box(page, "authors"), venues = await box(page, "venues");
  await expect(page.locator("#production-section, #subject-section, #people-section")).toHaveCount(0);
  expect(authors.x).toBeCloseTo(types.x, 0);
  expect(authors.y - types.bottom).toBeCloseTo(12, 0);
  expect(authors.y).toBeLessThan(venues.bottom);
});

test("Keyword ranking shows top ten selected-work counts while drill coverage and export stay complete", async ({ page, app }) => {
  const initial = await app.call("project.bibliometrics", {}) as Methods["project.bibliometrics"]["result"];
  const year = Math.max(...initial.choices.years) + 5;
  const input = ingestBibtex(Array.from({ length: 15 }, (_, i) => `@article{keywords${i}, title={Keyword fixture ${i}}, year={${year}}, doi={10.5555/keyword.layout.${i}}, keywords={${Array.from({ length: i + 1 }, (_, k) => `topic ${String(k).padStart(2, "0")}`).concat(["equal alpha", "equal beta"]).join(", ")}}}`).join("\n"));
  const admitted = await admitImport({ root: app.fixture.thesisRoot, importId: "I-0002", format: "bibtex", adapterVersion: input.adapterVersion, payloadHash: input.payloadHash, inputName: "keywords.bib", entries: input.entries.map((entry, i) => ({ ...entry, fields: { ...entry.fields, keywords: Array.from({ length: i + 1 }, (_, k) => `topic ${String(k).padStart(2, "0")}`).concat(["equal alpha", "equal beta"]) } })), state: loadLibraryState(app.fixture.thesisRoot), policy: { admitWithoutIdentifier: true }, actor: { id: "ui-test" }, ts: "2026-10-25T10:00:00.000Z" });
  expect(admitted.accepted).toBe(true);
  const selected = await app.call("project.bibliometrics", { yearFrom: year - 4, yearTo: year }) as Methods["project.bibliometrics"]["result"];
  const expected = ["equal alpha", "equal beta", ...Array.from({ length: 8 }, (_, i) => `topic ${String(i).padStart(2, "0")}`)];
  expect(selected.byKeyword.rows.length).toBe(17);
  await openApp(page, app, "#/library/bibliometrics");
  await page.locator("#scope-since").selectOption(String(year - 4));
  await expect(page.locator("#scope-note")).toContainText("15 selected works");
  await expect(page.locator("#keywords-list button")).toHaveText(expected);
  await expect(page.locator("#keywords-list b")).toHaveText(["15", "15", "15", "14", "13", "12", "11", "10", "9", "8"]);
  await expect(page.locator("#keywords-note")).toContainText("15/15");
  await expect(page.locator("#keywords-note")).toContainText("Top 10.");
  await page.locator("#keywords-list button").first().click();
  await expect(page.locator("#work-dialog-body li")).toHaveCount(15);
  // The mockup cancels Escape on #work-dialog (cancel -> preventDefault); the Close button is the way out.
  await page.locator("#work-dialog").getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator("#work-dialog")).not.toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.locator("#dashboard-export").click();
  const download = await downloadPromise;
  const exported = JSON.parse(await readFile((await download.path())!, "utf8"));
  expect(exported.summary.byKeyword).toEqual(selected.byKeyword);
  expect(exported.works).toHaveLength(15);
  const omitted = await app.call("project.bibliometrics.works", { yearFrom: year - 4, yearTo: year, dimension: "keyword", key: "topic 14" }) as Methods["project.bibliometrics.works"]["result"];
  expect(omitted.total).toBe(1);
  await page.locator("#scope-reset").click();
  await expect(page.locator("#scope-note")).toContainText(`${initial.selectedWorks + 15} selected works`);
  await expect(page.locator("#keywords-list button")).toHaveCount(10);
});

test("Stacked dashboard preserves panels, responsive reading order and expanded states", async ({ page, app }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await openApp(page, app, "#/library/bibliometrics");
  await expect(page.locator("#scope-note")).toContainText("selected works");
  await expect(page.locator(".analysis-block")).toHaveCount(10);
  await expect(page.locator(".analysis-section-title")).toHaveCount(2);
  const order = await page.locator(".analysis-block").evaluateAll(elements => elements.map(element => element.id));
  const dashboard = await page.locator(".dashboard-kpis").boundingBox();
  for (const id of ["network", "coverage"]) expect((await box(page, id)).width).toBeCloseTo(dashboard!.width, 0);
  const expand = page.getByRole("link", { name: "Expand year chart", exact: true });
  await expand.click();
  await expect(page.locator("#production-panel")).toBeVisible();
  await expect(page.locator("#types-panel")).toBeHidden();
  await expect(page.locator("#venues-panel")).toBeHidden();
  expect((await box(page, "production")).width).toBeGreaterThan(1200);
  await page.keyboard.press("Escape");
  await expect(expand).toBeFocused();
  await page.locator("#net-max").click();
  await expect(page.locator("#production-panel")).toBeHidden();
  await expect(page.locator("#network-panel")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#net-max")).toBeFocused();
  await page.setViewportSize({ width: 1300, height: 1000 });
  expect(await page.locator(".analysis-block").evaluateAll(elements => elements.map(element => element.id))).toEqual(order);
  let previousBottom = -Infinity;
  for (const id of order) {
    const current = await box(page, id.replace(/-panel$/, ""));
    expect(current.y).toBeGreaterThanOrEqual(previousBottom);
    expect(current.width).toBeCloseTo((await page.locator(".dashboard-kpis").boundingBox())!.width, 0);
    previousBottom = current.bottom;
  }
});
