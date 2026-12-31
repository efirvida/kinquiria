import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { saveTheme, type ThemeSnapshot } from "../../../packages/harness/dist/index.js";
import { importBibliography } from "./bibliography-seed.ts";
import { libraryDir } from "./keyword-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/**
 * The numbers on the Vocabulary, Themes and Bibliometrics pages, counted a second time. Nothing here asks the server for a
 * count or uses its code: the records are read from the files of the libraries and counted in a few plain lines.
 */
interface Work {
  readonly ref: string;
  readonly kind: string;
  /** Its identifiers: the same work in two libraries has the same DOI. */
  readonly ids: readonly string[];
  readonly keywords: readonly string[];
  readonly years: readonly string[];
  readonly venues: readonly string[];
  /** One for each author of each version. */
  readonly authors: readonly string[];
}

/** Every work of a library as its record files say it. The library was only imported, so a record has one revision. */
function worksOf(app: LibraryApp, libraryId: string): Work[] {
  const root = join(libraryDir(app, libraryId), "ledger/revisions");
  const records = new Map<string, Record<string, unknown>>();
  for (const folder of readdirSync(root))
    for (const file of readdirSync(join(root, folder))) {
      const record = JSON.parse(readFileSync(join(root, folder, file), "utf8")) as Record<string, unknown>;
      const id = String(record.id);
      if (!/^[SVKPH]-/.test(id)) continue;
      expect(records.has(id), `${id} has one revision`).toBe(false);
      records.set(id, record);
    }
  const all = (letter: string) => [...records.values()].filter((record) => String(record.id).startsWith(`${letter}-`));
  const versions = all("V");
  return all("S").map((source) => {
    const mine = versions.filter((version) => version.sourceId === source.id);
    const said = (field: string) => mine.flatMap((version) => (version[field] === undefined ? [] : [String(version[field])]));
    return {
      ref: `${libraryId}:${source.id}`,
      kind: String(source.workKind),
      ids: (source.externalIds as { scheme: string; value: string }[]).map((id) => `${id.scheme} ${id.value}`.toLowerCase()),
      keywords: (source.keywordLabels as string[]).map((id) => String(records.get(id)?.label)),
      years: said("issued").map((date) => date.slice(0, 4)),
      venues: [...new Set(said("container"))],
      authors: all("H")
        .filter((link) => link.role === "author" && mine.some((version) => version.id === link.sourceVersionId))
        .map((link) => `${libraryId}::${link.authorId}`),
    };
  });
}

const KEYWORDS = ["fatigue", "adhesive joint", "cohesive zone model", "CZM", "moisture", "test method", "S-N curve"];
const VENUES = ["Composite Structures", "Journal of Adhesion", "Experimental Mechanics"];
/** Forty works with no pattern a mistake could hide in: some without a year, a venue or a keyword, some with several. */
function bibliography(): string {
  return Array.from({ length: 40 }, (_, i) => {
    const keywords = KEYWORDS.filter((_keyword, k) => (i * 11 + k * 5) % (k + 3) === 0);
    const authors = [`Author${i % 6}, A.`, ...(i % 3 === 0 ? [`Author${(i % 5) + 6}, B.`] : [])];
    const fields = [
      `title={Counted work ${i}}`,
      `author={${authors.join(" and ")}}`,
      `doi={10.5555/counted.${i}}`,
      ...(i % 7 === 0 ? [] : [`year={${2010 + ((i * i) % 9)}}`]),
      ...(i % 5 === 0 ? [] : [`journal={${VENUES[(i * 2) % 3]}}`]),
      ...(keywords.length === 0 ? [] : [`keywords={${keywords.join(", ")}}`]),
    ];
    return `@article{counted-${i},\n  ${fields.join(",\n  ")}\n}`;
  }).join("\n\n");
}

const has = (work: Work, ...wanted: string[]) => work.keywords.some((keyword) => wanted.some((one) => one.toLowerCase() === keyword.toLowerCase()));
/** How many works carry each value; a work counts once for a value. */
function tally(works: readonly Work[], of: (work: Work) => readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const work of works) for (const value of new Set(of(work))) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}
const entries = (counts: Map<string, number>) => [...counts].map(([name, count]) => `${name}: ${count}`).sort();

/** The names and the numbers of a ranking, all of its rows. */
async function ranking(page: Page, id: string): Promise<string[]> {
  const block = page.locator(`#${id}-list`);
  const more = page.locator(`button[aria-controls="${id}-list"]`);
  if (await more.isVisible()) await more.click();
  const rows = await block.locator("li").evaluateAll((items) => items.map((item) => `${item.querySelector(".rank-link")?.textContent}: ${item.querySelector("b")?.textContent}`));
  return rows.sort();
}

async function seed(app: LibraryApp): Promise<Work[]> {
  writeFileSync(join(app.fixture.projectDir, "counted.bib"), bibliography());
  await importBibliography(app, "counted.bib", "thesis");
  return worksOf(app, "thesis");
}

test("Keywords: the references of every keyword and of a preferred term, and the totals under the list", async ({ page, app }) => {
  const works = await seed(app);
  await app.call("vocabulary.concept.bind", { forms: ["cohesive zone model", "czm"], preferredLabel: "cohesive zone model" });
  await openApp(page, app, "#/library/keywords");
  await page.locator("#kt-scope-button").click();
  await page.getByRole("menuitemradio", { name: /^Thesis/ }).click();
  const rows = page.locator("#keyword-rows tr[data-id]");
  await expect(rows.first()).toBeVisible();
  const shown = await rows.evaluateAll((all) => all.map((row) => `${row.querySelector(".cell-title")?.textContent}: ${row.querySelector(".r.tnum")?.textContent}`));

  const both = works.filter((work) => has(work, "cohesive zone model", "CZM"));
  const one = (word: string) => works.filter((work) => has(work, word)).length;
  // The sample has works with both spellings, which the term counts once.
  expect(both.length).toBeLessThan(one("cohesive zone model") + one("CZM"));
  const expected = tally(works, (work) => work.keywords.filter((keyword) => !/^(cohesive zone model|czm)$/i.test(keyword)));
  expected.set("cohesive zone model", both.length);
  expect(shown.sort()).toEqual(entries(expected));
  const without = works.filter((work) => work.keywords.length === 0).length;
  expect(without).toBeGreaterThan(0);
  await expect(page.locator("#kt-denom")).toContainText(`${expected.size} of ${expected.size} keywords · ${works.length} references, ${without} without keywords`);
});

test("Themes: confirmed and proposed references of each theme", async ({ page, app }) => {
  const works = await seed(app);
  const theme = (id: string, label: string, includes: string[]): ThemeSnapshot =>
    ({ id, label, definition: `${label}.`, includes, excludes: [], seeds: [] }) as unknown as ThemeSnapshot;
  const themes = [theme("loads", "Loads", ["fatigue", "s-n curve"]), theme("ageing", "Ageing", ["moisture"])];
  for (const one of themes) await saveTheme(libraryDir(app), { theme: one, approvedBy: "human:Example", ts: "2026-10-01T09:00:00.000Z", note: "Created" });
  await app.call("taxonomy.assign.run", {});
  const loads = works.filter((work) => has(work, "fatigue", "S-N curve"));
  const ageing = works.filter((work) => has(work, "moisture"));
  expect(loads.length).toBeGreaterThan(3);
  for (const work of loads.slice(0, 3)) await app.call("taxonomy.assign.confirm", { sourceRef: work.ref, themeId: "loads" });

  await openApp(page, app, "#/library/taxonomy");
  const counts = async (label: string) => {
    const row = page.getByRole("row").filter({ has: page.locator(".cell-title").getByText(label, { exact: true }) }).first();
    await expect(row).toBeVisible();
    // The open problems of its works are counted beside them.
    return (await row.locator("td.r.tnum").allTextContents()).slice(0, 2);
  };
  expect(await counts("Loads")).toEqual(["3", String(loads.length - 3)]);
  expect(await counts("Ageing")).toEqual(["0", String(ageing.length)]);
});

test("Bibliometrics: the totals, the charts and what is missing", async ({ page, app }) => {
  await seed(app);
  // The page counts every library of the project.
  const thesis = worksOf(app, "thesis");
  const known = new Set(thesis.flatMap((work) => work.ids));
  // A work that both libraries have is one work, as the first library has it.
  const again = worksOf(app, "lab-shared").filter((work) => work.ids.some((id) => known.has(id)));
  expect(again).toHaveLength(2);
  const works = [...thesis, ...worksOf(app, "lab-shared").filter((work) => !again.some((one) => one.ref === work.ref))];
  const year = (work: Work) => work.years.slice(0, 1);
  const dated = works.filter((work) => work.years.length > 0);
  await openApp(page, app, "#/library/bibliometrics");
  const kpi = (name: string) => page.locator("#kpis > div").filter({ has: page.locator("dt", { hasText: new RegExp(`^${name}$`) }) }).locator("dd").first();
  await expect(kpi("Works")).toHaveText(String(works.length));
  const years = [...new Set(works.flatMap(year))].sort();
  await expect(kpi("Years")).toHaveText(`${years[0]}–${years.at(-1)}`);
  await expect(kpi("Authors")).toHaveText(String(new Set(works.flatMap((work) => work.authors)).size));
  await expect(kpi("Venues")).toHaveText(String(new Set(works.flatMap((work) => work.venues)).size));

  const bars = await page.locator("#production-chart g > title").allTextContents();
  // A year without works has its place too: the years are a line of time.
  const inYear = new Map([...tally(works, year)].map(([name, count]) => [Number(name), count]));
  const first = Number(years[0]);
  const every = Array.from({ length: Number(years.at(-1)) - first + 1 }, (_, at) => first + at);
  expect(bars.sort()).toEqual(every.map((one) => `${one}: ${inYear.get(one) ?? 0} ${inYear.get(one) === 1 ? "work" : "works"}`));
  expect(await ranking(page, "venues")).toEqual(entries(tally(works, (work) => work.venues)));
  expect((await ranking(page, "keywords")).map((row) => row.toLowerCase()).sort()).toEqual(entries(tally(works, (work) => work.keywords.map((keyword) => keyword.toLowerCase()))));
  // An author is counted once for each version of a work.
  const times = new Map<string, number>();
  for (const author of works.flatMap((work) => work.authors)) times.set(author, (times.get(author) ?? 0) + 1);
  expect((await ranking(page, "authors")).map((row) => Number(row.split(": ").at(-1))).sort((a, b) => a - b)).toEqual([...times.values()].sort((a, b) => a - b));
  expect((await ranking(page, "types")).map((row) => Number(row.split(": ").at(-1))).sort((a, b) => a - b)).toEqual([...tally(works, (work) => [work.kind]).values()].sort((a, b) => a - b));

  await page.getByRole("toolbar", { name: "Bibliometrics" }).getByRole("button", { name: "What is missing" }).click();
  for (const [name, known] of [
    ["Year", dated.length],
    ["Venue", works.filter((work) => work.venues.length > 0).length],
    ["Keywords", works.filter((work) => work.keywords.length > 0).length],
  ] as const)
    await expect(page.getByRole("row", { name: `${name} ${known} of ${works.length} ${works.length - known}`, exact: true })).toBeVisible();

  // A period counts the works of its years, and nothing else.
  await page.getByRole("toolbar", { name: "Bibliometrics" }).getByRole("button", { name: "Charts" }).click();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  const since = page.locator("#scope-since");
  const period = (await since.locator("option").nth(1).textContent()) ?? "";
  await since.selectOption({ index: 1 });
  const [from = 0, until = 0] = period.split("–").map(Number);
  await expect(kpi("Works")).toHaveText(String(works.filter((work) => year(work).some((one) => Number(one) >= from && Number(one) <= until)).length));
});
