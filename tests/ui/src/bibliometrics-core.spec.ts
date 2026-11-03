import { readFile } from "node:fs/promises";
import { admitImport, ingestBibtex, loadLibraryState } from "../../../packages/library/dist/index.js";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

type Summary = Methods["project.bibliometrics"]["result"];
const rankings = ["venues", "keywords", "types", "authors", "institutions", "countries"];

test("Core rankings disclose all returned rows independently without changing coverage or export", async ({ page, app }) => {
  // Exercise the real renderer through its public RPC, with controlled high-cardinality responses.
  let returned: Summary;
  await page.route("**/rpc", async route => {
    if (route.request().postDataJSON().method !== "project.bibliometrics") return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    const data = body.result;
    for (const key of ["byVenue", "byKeyword", "byKind", "byAuthor", "byInstitution", "byCountry"] as const) {
      data[key] = { ...data[key], rows: Array.from({ length: 13 }, (_, i) => ({ key: `record-${String(i).padStart(2, "0")}`, label: `Recorded label ${i}`, count: 13 - i })) };
    }
    data.byYear.rows = Array.from({ length: 15 }, (_, i) => ({ key: String(2000 + i), count: 1 }));
    data.citations.distribution = Array.from({ length: 12 }, (_, i) => ({ key: `Returned band ${i}`, count: i }));
    data.citations = { ...data.citations, rows: Array.from({ length: 13 }, (_, i) => ({ sourceId: `S-${String(i + 1).padStart(4, "0")}`, qualifiedRef: `thesis:S-${String(i + 1).padStart(4, "0")}`, title: `Recorded work ${i}`, count: 13 - i, asOf: "2026-10-24", descriptorId: `D-${i}` })) };
    returned = data;
    await route.fulfill({ response, json: body });
  });
  await openApp(page, app, "#/library/bibliometrics");
  await expect(page.locator("#scope-note")).toContainText("selected works");
  const coverage = await page.locator("#coverage-table").innerText();
  for (const id of [...rankings, "citations"]) {
    const panel = page.locator(`#${id}-panel`), rows = page.locator(id === "citations" ? "#cited-table tr" : `#${id}-list li`);
    // Countries open on the map (mockup #countries-map); the ranking is the alternative view.
    if (id === "countries") await panel.getByRole("button", { name: "Ranking", exact: true }).click();
    await expect(rows).toHaveCount(10);
    const toggle = panel.getByRole("button", { name: "Show all", exact: true });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await expect(rows).toHaveCount(13);
    const expectedLabels = Array.from({ length: 13 }, (_, i) => id === "citations" ? `Recorded work ${i}` : id === "types" ? `record-${String(i).padStart(2, "0")}` : `Recorded label ${i}`);
    await expect(rows.locator("button.rank-link")).toHaveText(expectedLabels);
    await expect(panel.getByRole("button", { name: "Show top 10", exact: true })).toHaveAttribute("aria-expanded", "true");
    await panel.getByRole("button", { name: "Show top 10", exact: true }).click();
    await expect(rows).toHaveCount(10);
  }
  expect(await page.locator("#coverage-table").innerText()).toBe(coverage);
  await expect(page.locator("#snapshot-list li")).toHaveCount(returned!.citations.distribution.length);
  await page.locator("#production-panel summary").click();
  await expect(page.locator("#production-table tr")).toHaveCount(15);
  const download = page.waitForEvent("download");
  await page.locator("#dashboard-export").click();
  const exported = JSON.parse(await readFile((await (await download).path())!, "utf8"));
  expect(exported.summary).toEqual(returned!);
  expect(exported.works).toHaveLength(returned!.selectedWorks);
});

test("Core ranking boundary and backend cap never imply a complete held ranking", async ({ page, app }) => {
  await page.route("**/rpc", async route => {
    if (route.request().postDataJSON().method !== "project.bibliometrics") return route.continue();
    const response = await route.fetch(), body = await response.json();
    for (const [key, size] of [["byVenue", 10], ["byKeyword", 100], ["byCountry", 0]] as const) body.result[key].rows = Array.from({ length: size }, (_, i) => ({ key: `key-${i}`, count: 1 }));
    body.result.rankingLimit = 100;
    body.result.citations.truncated = true;
    body.result.citations.rows = Array.from({ length: 100 }, (_, i) => ({ sourceId: `S-${i}`, title: `Work ${i}`, qualifiedRef: `thesis:S-${i}`, count: 100 - i, asOf: "2026-10-24", descriptorId: `D-${i}` }));
    await route.fulfill({ response, json: body });
  });
  await openApp(page, app, "#/library/bibliometrics");
  await expect(page.locator("#venues-list li")).toHaveCount(10);
  // library-bibliometrics.html ships every "Show all" with the hidden attribute and no script shows it:
  // with nothing more than the top ten to show there is no disclosure at all.
  await expect(page.locator("#venues-panel .rank-disclosure")).toHaveCount(0);
  await expect(page.locator("#countries-panel .rank-disclosure")).toHaveCount(0);
  for (const id of ["keywords", "citations"]) {
    const panel = page.locator(`#${id}-panel`);
    await panel.getByRole("button", { name: "Show all available rows", exact: true }).click();
    await expect(page.locator(id === "keywords" ? "#keywords-list li" : "#cited-table tr")).toHaveCount(100);
    await expect(panel).toContainText("API");
    await expect(panel).toContainText("100");
  }
  await expect(page.locator("#keywords-note")).toContainText("may be incomplete");
  await expect(page.locator("#citations-note")).toContainText("incomplete");
});

test("Core periods use held-year five-year windows and send both inclusive bounds through export", async ({ page, app }) => {
  const years = [1990, 1991, 1995, 1996, 2000];
  const input = ingestBibtex(years.map((year, i) => `@article{period${i}, title={Period work ${i}}, year={${year}}, doi={10.5555/core.period.${i}}}`).join("\n"));
  expect((await admitImport({ root: app.fixture.thesisRoot, importId: "I-0002", format: "bibtex", adapterVersion: input.adapterVersion, payloadHash: input.payloadHash, inputName: "period.bib", entries: input.entries, state: loadLibraryState(app.fixture.thesisRoot), policy: { admitWithoutIdentifier: true }, actor: { id: "ui-test" }, ts: "2026-10-25T10:00:00.000Z" })).accepted).toBe(true);
  const initial = await app.call("project.bibliometrics", {}) as Summary;
  const latest = Math.max(...initial.choices.years), earliest = Math.min(...initial.choices.years);
  const periods = [];
  for (let to = latest; to >= earliest; to -= 5) periods.push({ from: to - 4, to });
  await openApp(page, app, "#/library/bibliometrics");
  await expect(page.locator("#scope-since option")).toHaveText(["All years + undated", ...periods.map(p => `${p.from}–${p.to}`)]);
  const period = periods.at(-2)!;
  const params = { yearFrom: period.from, yearTo: period.to };
  const expected = await app.call("project.bibliometrics", params) as Summary;
  await page.locator("#scope-since").selectOption(String(period.from));
  await expect(page.locator("#scope-note")).toContainText(`${expected.selectedWorks} selected works`);
  const download = page.waitForEvent("download");
  await page.locator("#dashboard-export").click();
  const exported = JSON.parse(await readFile((await (await download).path())!, "utf8"));
  expect(exported.filters).toEqual(params);
  expect(exported.summary).toEqual(expected);
  expect(exported.works.every((work: { year: number }) => work.year >= period.from && work.year <= period.to)).toBe(true);
  await page.locator("#scope-reset").click();
  await expect(page.locator("#scope-note")).toContainText(`${initial.selectedWorks} selected works`);
  await expect(page.locator("#scope-since")).toHaveValue("");
  // The dashboard covers the whole project: picking a library in the side panel does not rescope it.
  await page.getByRole("complementary", { name: "Library side panel", exact: true }).getByRole("treeitem", { name: /^Lab shared/ }).click();
  await expect(page.locator("#scope-note")).toContainText(`${initial.selectedWorks} selected works`);
  await expect(page.locator("#scope-since")).toHaveValue("");
  await expect(page.locator(".dashboard-heading p")).toContainText("All libraries in this project");
});

test("Core coverage explains work gaps separately from authorships with native secondary details", async ({ page, app }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const data = await app.call("project.bibliometrics", {}) as Summary;
  await openApp(page, app, "#/library/bibliometrics");
  await expect(page.locator("#coverage-title")).toHaveText("What’s recorded for this selection?");
  await expect(page.locator("#coverage-panel")).toContainText("This is not a score of scientific quality.");
  await expect(page.locator("#coverage-example")).toContainText(`${data.byYear.counted} of ${data.selectedWorks} works`);
  await expect(page.locator("#coverage-panel")).toContainText("Missing does not mean zero.");
  const details = page.locator("#coverage-panel details");
  await expect(details).not.toHaveAttribute("open", "");
  await details.locator("summary").click();
  await expect(details).toHaveAttribute("open", "");
  await expect(details).toContainText("An authorship is one person credited on one version");
  await expect(page.locator("#refresh-unavailable")).toContainText("Unavailable");
  await expect(page.locator("#citation-provider option")).toHaveText(data.choices.providers.length ? [...data.choices.providers] : ["No provider metadata"]);
  await expect(page.locator(".dashboard-sample, .agent-commentary")).toHaveCount(0);
  const columns = await page.locator(".coverage-layout > *").evaluateAll(elements => elements.map(e => e.getBoundingClientRect().width));
  expect(columns[0]).toBeCloseTo(columns[1] ?? Number.NaN, 0);
});
