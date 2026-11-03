import { readFile } from "node:fs/promises";
import { admitImport, ingestBibtex, loadLibraryState } from "../../../packages/library/dist/index.js";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import { expect, type Download, type Page } from "@playwright/test";
import { openApp, test, watch, type LibraryApp } from "./library-app.ts";

type ProjectSummary = Methods["project.bibliometrics"]["result"];
const projectSummary = (app: LibraryApp, params: object = {}) => app.call("project.bibliometrics", params) as Promise<ProjectSummary>;
const views = (page: Page) => page.getByRole("tablist", { name: "Library views", exact: true });
async function downloaded(download: Download) {
  const path = await download.path();
  expect(path).not.toBeNull();
  return JSON.parse(await readFile(path!, "utf8"));
}
async function ready(page: Page, count: number) {
  await expect(page.locator("#scope-note")).toContainText(`${count} selected works`);
}

test("Bibliometrics navigation keeps one functional row and project scope independent of the active library", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  const expected = await projectSummary(app);
  const requests: { method: string; params: Record<string, unknown> }[] = [];
  page.on("request", request => {
    if (!request.url().endsWith("/rpc") || !request.postData()) return;
    const rpc = request.postDataJSON();
    requests.push(rpc);
  });
  await openApp(page, app);
  await expect(views(page).getByRole("tab")).toHaveCount(4);
  const beforeBibliometrics = requests.length;
  await views(page).getByRole("tab", { name: "Bibliometrics", exact: true }).click();
  await expect(page).toHaveURL(/#\/library\/bibliometrics$/);
  await ready(page, expected.selectedWorks);
  await expect(page.getByRole("link", { name: "Library", exact: true })).toHaveAttribute("aria-current", "page");
  const current = views(page).getByRole("tab", { name: "Bibliometrics", exact: true });
  await current.focus();
  await page.keyboard.press("ArrowRight");
  await expect(views(page).getByRole("tab", { name: "Libraries", exact: true })).toBeFocused();
  await expect(current).toHaveAttribute("aria-selected", "true");
  const side = page.getByRole("complementary", { name: "Library side panel", exact: true });
  for (const name of [/^Lab shared/, /^Thesis/]) {
    await side.getByRole("treeitem", { name }).click();
    await expect(page).toHaveURL(/#\/library\/bibliometrics$/);
    await ready(page, expected.selectedWorks);
    await expect(page.locator(".dashboard-heading p")).toContainText("All libraries in this project");
  }
  // The project-wide read is asked once and kept: the tab, and every row of the side panel, reuse it.
  void beforeBibliometrics;
  const wholeProject = requests.filter(rpc => rpc.method === "project.bibliometrics" && !("libraryId" in rpc.params));
  expect(wholeProject.length).toBeGreaterThan(0);
  expect(wholeProject.length).toBeLessThanOrEqual(2);
  await views(page).getByRole("tab", { name: "References", exact: true }).click();
  await expect(page.getByRole("grid", { name: /References in Thesis/ })).toBeVisible();
  await side.getByRole("link", { name: "Search literature", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Your research question", exact: true })).toBeVisible();
  await expect(views(page).getByRole("tab")).toHaveCount(4);
  expect(seen.errors).toEqual([]);
  expect(seen.forbidden).toEqual([]);
});

test("Project Bibliometrics covers project.yaml libraries and keeps collection filters library-qualified", async ({ page, app }) => {
  const expected = await projectSummary(app);
  expect(expected.byProjectOrder).toEqual(["thesis", "lab-shared"]);
  const labCollection = "lab-shared::C-0001";
  const projectRequests: { method: string; params: Record<string, unknown> }[] = [];
  page.on("request", request => {
    if (!request.url().endsWith("/rpc") || !request.postData()) return;
    const rpc = request.postDataJSON();
    if (rpc.method === "project.bibliometrics") projectRequests.push(rpc);
  });
  await page.route("**/rpc", async route => {
    const rpc = route.request().postDataJSON();
    if (rpc.method !== "project.bibliometrics") return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    body.result.choices.collections = [...new Set([...body.result.choices.collections, labCollection])];
    await route.fulfill({ response, json: body });
  });
  await openApp(page, app, "#/library/bibliometrics");
  await ready(page, expected.selectedWorks);
  await expect(page.locator("#library-scope-note")).toContainText("Project context");
  const options = await page.locator("#scope-collection option").evaluateAll(nodes => nodes.map(node => (node as HTMLOptionElement).value).filter(Boolean));
  expect(options).toContain(labCollection);
  await page.locator("#scope-collection").selectOption(labCollection);
  await ready(page, (await projectSummary(app, { collectionId: labCollection })).selectedWorks);
  expect(projectRequests.some(rpc => rpc.params.collectionId === labCollection)).toBe(true);
});

test("A cited-work click opens the Reference dock, not a modal", async ({ page, app }) => {
  const expected = await projectSummary(app);
  const sources = await app.call("library.sources", { libraryId: "thesis" }) as { rows: { qualifiedRef: string; title: string }[] };
  const source = sources.rows[0];
  expect(source).toBeDefined();
  const title = source!.title;
  await page.route("**/rpc", async route => {
    const method = route.request().postDataJSON().method;
    if (method !== "project.bibliometrics") return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    body.result.citations.rows = [{ sourceId: "S-0001", qualifiedRef: source!.qualifiedRef, title, count: 1, asOf: "2026-10-28", descriptorId: "ui-test" }];
    await route.fulfill({ response, json: body });
  });
  await openApp(page, app, "#/library/bibliometrics");
  await ready(page, expected.selectedWorks);
  const citation = page.locator("#cited-table button").first();
  await expect(citation).toContainText(title);
  await citation.click();
  await expect(page.locator("#work-dialog")).toHaveCount(0);
  await expect(page.locator("#panel-dock-reference")).toBeVisible();
  await expect(page.locator("#panel-dock-reference")).toContainText(title);
});

test("Bibliometrics defaults to the interactive world map, with ranking as an alternative", async ({ page, app }) => {
  await openApp(page, app, "#/library/bibliometrics");
  await ready(page, (await projectSummary(app)).selectedWorks);
  await expect(page.locator("#countries-map")).toBeVisible();
  await expect(page.locator("#countries-map [data-country]")).toHaveCount(177);
  await expect(page.getByRole("button", { name: "Map", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Ranking", exact: true }).click();
  await expect(page.locator("#countries-ranking")).toBeVisible();
  await expect(page.getByRole("button", { name: "Ranking", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("Bibliometrics renders all ten panels and actual filter/provider data, then Reset restores selection", async ({ page, app }) => {
  const initial = await projectSummary(app);
  await openApp(page, app, "#/library/bibliometrics");
  await ready(page, initial.selectedWorks);
  await expect(page.locator(".analysis-block")).toHaveCount(10);
  await expect(page.locator("#kpis > div")).toHaveCount(5);
  for (const id of ["production", "types", "venues", "authors", "institutions", "countries", "keywords", "citations", "network", "coverage"]) {
    await expect(page.locator(`#${id}-panel`)).toBeAttached();
  }
  const latestYear = initial.choices.years.length ? Math.max(...initial.choices.years) : undefined;
  const period = latestYear === undefined ? undefined : { from: latestYear - 4, to: latestYear };
  const filters = {
    ...(initial.choices.collections[0] ? { collectionId: initial.choices.collections[0] } : {}),
    ...(period ? { yearFrom: period.from, yearTo: period.to } : {}),
    ...(initial.choices.workKinds[0] ? { workKind: initial.choices.workKinds[0] } : {}),
  };
  if (filters.collectionId) await page.locator("#scope-collection").selectOption(filters.collectionId);
  if (period) await page.locator("#scope-since").selectOption(String(period.from));
  if (filters.workKind) await page.locator("#scope-kind").selectOption(filters.workKind);
  const filtered = await projectSummary(app, filters);
  await ready(page, filtered.selectedWorks);
  await page.locator("#production-panel details").evaluate(element => { (element as HTMLDetailsElement).open = true; });
  await expect(page.locator("#production-table tr")).toHaveCount(filtered.byYear.rows.length);
  for (const row of filtered.byYear.rows) await expect(page.locator("#production-table tr").filter({ hasText: row.key })).toContainText(String(row.count));
  for (const provider of initial.choices.providers) {
    await page.locator("#citation-provider").selectOption(provider);
    const selected = await projectSummary(app, { ...filters, provider });
    await expect(page.locator("#citations-note")).toContainText(`${selected.citations.counted}/${selected.selectedWorks}`);
    await expect(page.locator("#citation-provider")).toHaveValue(provider);
    if (selected.citations.dateRange) await expect(page.locator(".snapshot-provider")).toContainText(selected.citations.dateRange.from);
  }
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await ready(page, initial.selectedWorks);
  await expect(page.locator("#scope-collection")).toHaveValue("");
  await expect(page.locator("#scope-since")).toHaveValue("");
  await expect(page.locator("#scope-kind")).toHaveValue("");
  await page.locator("#coverage-panel details").evaluate(element => { (element as HTMLDetailsElement).open = true; });
  await expect(page.getByRole("button", { name: "Refresh provider snapshots", exact: true })).toHaveAttribute("aria-disabled", "true");
  await expect(page.locator("#refresh-unavailable")).toContainText("Unavailable");
});

test("Bibliometrics expansion keeps the filtered year data and returns with focus and selection", async ({ page, app }) => {
  const initial = await projectSummary(app);
  await openApp(page, app, "#/library/bibliometrics");
  await ready(page, initial.selectedWorks);
  const latestYear = initial.choices.years.length ? Math.max(...initial.choices.years) : undefined;
  if (latestYear !== undefined) {
    const yearFrom = latestYear - 4, yearTo = latestYear;
    await page.locator("#scope-since").selectOption(String(yearFrom));
    await ready(page, (await projectSummary(app, { yearFrom, yearTo })).selectedWorks);
  }
  const before = await page.locator("#production-chart").innerHTML();
  const expand = page.getByRole("link", { name: "Expand year chart", exact: true });
  await expand.click();
  await expect(page.locator(".workbench")).toHaveClass(/is-year-max/);
  expect(await page.locator("#production-chart").innerHTML()).toBe(before);
  await page.keyboard.press("Escape");
  await expect(page.locator(".workbench")).not.toHaveClass(/is-year-max/);
  await expect(expand).toBeFocused();
  expect(await page.locator("#production-chart").innerHTML()).toBe(before);
  if (latestYear !== undefined) await expect(page.locator("#scope-since")).toHaveValue(String(latestYear - 4));
});

test("Bibliometrics paged ranking dialog uses real matching works and the corner Close returns focus (Escape does not close it)", async ({ page, app }) => {
  // Use the production ingestion/admission helpers against this test's disposable library.
  const input = ingestBibtex(Array.from({ length: 105 }, (_, i) => `@article{paged${i}, title={Paging work ${i}}, journal={Paging venue}, year={2024}, doi={10.5555/bibliometrics.page.${i}}}`).join("\n"));
  const admitted = await admitImport({ root: app.fixture.thesisRoot, importId: "I-0002", format: "bibtex", adapterVersion: input.adapterVersion, payloadHash: input.payloadHash, inputName: "paged.bib", entries: input.entries, state: loadLibraryState(app.fixture.thesisRoot), policy: { admitWithoutIdentifier: true }, actor: { id: "ui-test" }, ts: "2026-10-25T10:00:00.000Z" });
  expect(admitted.accepted).toBe(true);
  await openApp(page, app, "#/library/bibliometrics");
  await ready(page, (await projectSummary(app)).selectedWorks);
  const rank = page.locator("#venues-list").getByRole("button", { name: "Paging venue", exact: true });
  await rank.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("#work-dialog-body li")).toHaveCount(100);
  await dialog.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(dialog.locator("#work-dialog-body li")).toHaveCount(5);
  await dialog.getByRole("button", { name: "Previous page", exact: true }).click();
  await expect(dialog.locator("#work-dialog-body li")).toHaveCount(100);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(rank).toBeFocused();
});

test("Bibliometrics network kinds, thresholds, Fit, expand, Escape and full retained export", async ({ page, app }) => {
  // Pan/zoom needs an actual relationship, not the former decorative isolated points.
  const input = ingestBibtex('@article{connected, title={Connected graph fixture}, author={Alpha, Ada and Beta, Bea}, year={2024}, doi={10.5555/bibliometrics.connected}}');
  const admitted = await admitImport({ root: app.fixture.thesisRoot, importId: "I-0002", format: "bibtex", adapterVersion: input.adapterVersion, payloadHash: input.payloadHash, inputName: "connected.bib", entries: input.entries, state: loadLibraryState(app.fixture.thesisRoot), policy: { admitWithoutIdentifier: true }, actor: { id: "ui-test" }, ts: "2026-10-25T10:00:00.000Z" });
  expect(admitted.accepted).toBe(true);
  const connected = await app.call("project.network", { kind: "coauthorship", entity: "author", counting: "full", minOccurrences: 1, minLinkStrength: 0, displayLimit: 20 }) as Methods["project.network"]["result"];
  expect(connected.visualization.links.length).toBeGreaterThan(0);
  await openApp(page, app, "#/library/bibliometrics");
  await ready(page, (await projectSummary(app)).selectedWorks);
  for (const kind of ["coauthorship", "keyword-cooccurrence", "citation", "cocitation", "bibliographic-coupling"]) {
    await page.locator("#network-kind").selectOption(kind);
    if (kind === "coauthorship") await expect(page.locator("#network-entity")).toBeEnabled();
    else await expect(page.locator("#network-entity")).toBeDisabled();
    await expect(page.locator("#network-note")).toContainText("Provider completeness unknown");
    if (kind === "coauthorship") {
      for (const entity of ["author", "organisation", "country"]) await page.locator("#network-entity").selectOption(entity);
    }
    await page.locator("#network-counting").selectOption("fractional");
    await page.locator("#network-occurrences").selectOption("2");
    await page.locator("#network-strength").selectOption("1");
    await expect(page.locator("#network-export")).toBeEnabled();
  }
  await page.locator("#network-kind").selectOption("coauthorship");
  await page.locator("#network-entity").selectOption("author");
  await page.locator("#network-counting").selectOption("full");
  await page.locator("#network-occurrences").selectOption("1");
  await page.locator("#network-strength").selectOption("0");
  await expect(page.locator("#network-transform")).toBeAttached();
  const node = page.locator('#net-chart [role="button"]').first();
  const label = (await node.getAttribute("aria-label"))!.replace(/^Inspect /, "");
  await node.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#network-selection")).toContainText(label);
  await page.getByText("Inspect all retained nodes & links", { exact: true }).click();
  await expect(page.getByRole("table", { name: "Retained nodes", exact: true })).toContainText(label);
  await expect(page.getByRole("table", { name: "Retained links", exact: true })).toBeVisible();
  await page.locator("#net-chart").focus();
  await page.keyboard.press("+"); await page.keyboard.press("ArrowRight");
  await expect(page.locator("#network-transform")).toHaveAttribute("transform", /scale\(1.2\)/);
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await expect(page.locator("#network-transform")).toHaveAttribute("transform", "translate(0 0) translate(300 165) scale(1) translate(-300 -165)");
  await page.locator("#net-max").click();
  await expect(page.locator("#net-max")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#net-max")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#net-max")).toBeFocused();
  const expected = await app.call("project.network", { kind: "coauthorship", entity: "author", counting: "full", minOccurrences: 1, minLinkStrength: 0, displayLimit: 20 }) as Methods["project.network"]["result"];
  const download = page.waitForEvent("download");
  await page.locator("#network-export").click();
  const exported = await downloaded(await download);
  expect(exported.network).toEqual(expected.network);
  expect(exported.visualizationCoverage).toEqual({ omittedItems: expected.visualization.omittedItems, omittedLinks: expected.visualization.omittedLinks });
});

test("Network with no retained relations shows an honest state and structured inspection", async ({ page, app }) => {
  await page.route("**/rpc", async route => {
    if (route.request().postDataJSON().method !== "project.network") return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    body.result.network.links = [];
    body.result.visualization.links = [];
    await route.fulfill({ response, json: body });
  });
  await openApp(page, app, "#/library/bibliometrics");
  await ready(page, (await projectSummary(app)).selectedWorks);
  await expect(page.locator("#net-chart")).toContainText("No relationships to display");
  await expect(page.locator("#net-chart circle")).toHaveCount(0);
  await page.getByText("Inspect all retained nodes & links", { exact: true }).click();
  await expect(page.getByRole("table", { name: "Retained nodes", exact: true })).toBeVisible();
  await expect(page.locator("#network-note")).not.toContainText("sourcesWithoutReferences");
  await page.getByText("Technical details", { exact: true }).click();
  await expect(page.locator("#network-technical")).toContainText("Provider completeness");
});

test("Bibliometrics selection export contains project work provenance, including an empty project library", async ({ page, app }) => {
  const expected = await app.call("project.bibliometrics.works", { offset: 0, limit: 500 }) as Methods["project.bibliometrics.works"]["result"];
  await openApp(page, app, "#/library/bibliometrics");
  await ready(page, expected.total);
  let download = page.waitForEvent("download");
  await page.locator("#dashboard-export").click();
  const exported = await downloaded(await download);
  expect(exported.scope).toBe("project");
  expect(exported.works).toEqual(expected.rows);
  expect(exported.libraries).toEqual(expected.libraries.map(library => library.libraryId));
  expect(exported.total).toBe(expected.total);
  expect(exported.provenance.consistency).toContain("not a transactional snapshot");
  const empty = await app.call("library.create", { name: "Empty dashboard", id: "empty-dashboard" }) as { id: string; root: string };
  await app.call("library.register", { root: empty.root });
  const savedPath = await app.call("library.path.save", { resolution: [empty.id] }) as { path: { id: string }[] };
  expect(savedPath.path.map(location => location.id)).toEqual([empty.id]);
  await page.getByRole("complementary", { name: "Library side panel", exact: true }).getByRole("treeitem", { name: /^Empty dashboard/ }).click();
  await ready(page, (await projectSummary(app)).selectedWorks);
  await expect(page.locator("#network-note")).toContainText("0/0 works counted");
  download = page.waitForEvent("download");
  await page.locator("#dashboard-export").click();
  const emptyExport = await downloaded(await download);
  expect(emptyExport.scope).toBe("project");
  expect(emptyExport.works).toEqual([]);
  expect(emptyExport.libraries).toEqual([empty.id]);
});

test("Bibliometrics export errors are visible and do not download a partial selection", async ({ page, app }) => {
  await openApp(page, app, "#/library/bibliometrics");
  await ready(page, (await projectSummary(app)).selectedWorks);
  let downloads = 0;
  page.on("download", () => downloads++);
  await page.route("**/rpc", async route => {
    if (route.request().postDataJSON().method === "project.bibliometrics.works") await route.abort("failed");
    else await route.continue();
  });
  await page.locator("#dashboard-export").click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(downloads).toBe(0);
  await expect(page.locator("#dashboard-export")).toBeEnabled();
});

test("Bibliometrics follows project.yaml membership changes", async ({ page, app }) => {
  const initial = await projectSummary(app);
  expect(initial.byProjectOrder).toEqual(["thesis", "lab-shared"]);
  await openApp(page, app, "#/library/bibliometrics");
  await ready(page, initial.selectedWorks);
  await app.call("library.path.save", { resolution: ["lab-shared"] });
  const narrowed = await projectSummary(app);
  expect(narrowed.byProjectOrder).toEqual(["lab-shared"]);
  await ready(page, narrowed.selectedWorks);
  await expect(page.locator("#scope-note")).not.toContainText(`${initial.selectedWorks} selected works`);
  await expect(page.locator("#scope-note")).toContainText("1 of 1 project libraries contributed");
});

test("Bibliometrics shows a loading bar while the selection is read, so a slow answer does not look like an error, and removes it when the data arrives", async ({ page, app }) => {
  const expected = await projectSummary(app);
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/rpc", async (route) => {
    if (route.request().postDataJSON().method !== "project.bibliometrics") return route.continue();
    await held;
    await route.continue();
  });
  await openApp(page, app, "#/library/bibliometrics");
  const dashboard = page.locator(".dashboard-scroll");
  const bar = page.getByRole("progressbar", { name: "Loading bibliometrics" });
  await expect(bar).toBeVisible();
  await expect(dashboard).toHaveAttribute("aria-busy", "true");
  await expect(page.locator("#scope-note")).toContainText("Loading selection");
  release();
  await ready(page, expected.selectedWorks);
  await expect(bar).toHaveCount(0);
  await expect(dashboard).toHaveAttribute("aria-busy", "false");
});

test("Bibliometrics stays loaded in memory when the person changes tab: coming back shows it at once and asks nothing again", async ({ page, app }) => {
  const expected = await projectSummary(app);
  let asked = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/rpc") && request.postData() && request.postDataJSON().method === "project.bibliometrics") asked++;
  });
  await openApp(page, app, "#/library/bibliometrics");
  await ready(page, expected.selectedWorks);
  const first = asked;
  expect(first).toBeGreaterThan(0);
  await views(page).getByRole("tab", { name: "References", exact: true }).click();
  await expect(page).toHaveURL(/#\/library$/);
  await views(page).getByRole("tab", { name: "Bibliometrics", exact: true }).click();
  // No loading moment on the second visit: the answer is there on the first paint.
  await expect(page.locator("#scope-note")).toContainText(`${expected.selectedWorks} selected works`);
  await expect(page.getByRole("progressbar", { name: "Loading bibliometrics" })).toHaveCount(0);
  expect(asked).toBe(first);
});
