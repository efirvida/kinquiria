import { expect, type Page } from "@playwright/test";
import { openApp, startLibraryApp, test, type LibraryApp } from "./library-app.ts";
import { citationsOf } from "./library-parity.ts";

/*
 * How it is cited (library.html `#citing`): nothing is asked until the person does, the sentences that compare results come
 * first, the list is filtered by what the citations are for, and what was read is kept, also when a later read fails.
 * Semantic Scholar is a stand-in and the works are invented.
 */
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock", exact: true });
const fold = (page: Page) => dock(page).locator("details").filter({ has: page.getByText("How it is cited", { exact: true }) });
const rows = (page: Page) => fold(page).getByRole("list", { name: "Works that cite it" }).getByRole("listitem");
const show = (page: Page, title: RegExp) => page.getByRole("grid", { name: /^References in/ }).getByRole("row", { name: title }).click();
/** Gives the reference whose title starts so a DOI: those of the test project have none. */
async function giveDoi(app: LibraryApp, start: string, doi: string): Promise<void> {
  const { rows: sources } = (await app.call("library.sources", {})) as { rows: { qualifiedRef: string; title: string }[] };
  const { qualifiedRef } = sources.find(({ title }) => title.startsWith(start)) ?? {};
  await app.call("library.source.edit", { qualifiedRef, fields: { doi } });
}

test("a person reads how a reference is cited, filters it, and keeps it when a later read fails", async ({ page }) => {
  const asked: string[] = [];
  let answers = true;
  const app = await startLibraryApp({
    discoverHttp: {
      async get(url: string) {
        if (!url.includes("api.semanticscholar.org")) return { status: 404, headers: {}, body: "" };
        asked.push(url);
        return answers ? citationsOf(url) : { status: 500, headers: {}, body: "" };
      },
    },
  });
  try {
    await giveDoi(app, "Reduced order models", "10.5555/read.1");
    await giveDoi(app, "Immersed boundary methods", "10.5555/other.1");
    await openApp(page, app);
    await show(page, /^Reduced order models/);
    await expect(fold(page)).toContainText("not read yet");
    await fold(page).getByText("How it is cited", { exact: true }).click();
    expect(asked).toEqual([]);
    await fold(page).getByRole("button", { name: "Read how it is cited" }).click();

    await expect(fold(page)).toContainText("40 of 68 citations have their sentence · Semantic Scholar, 2026-10-25");
    await expect(rows(page)).toHaveCount(5);
    await expect(rows(page).first()).toContainText("compares results");
    await expect(rows(page).first().getByRole("link")).toHaveAttribute("href", "https://doi.org/10.5555%2Fciting.1");
    await expect(fold(page)).not.toContainText(/supports|contradicts/);

    await fold(page).getByRole("button", { name: "Show all 40" }).click();
    await expect(rows(page)).toHaveCount(40);
    const kinds = fold(page).getByRole("combobox", { name: "Show citations" });
    await kinds.selectOption({ label: "Uses its method · 3" });
    await expect(rows(page)).toHaveCount(3);
    await kinds.selectOption({ label: "No label · 21" });
    await expect(rows(page)).toHaveCount(5);
    await expect(rows(page).locator(".chip")).toHaveCount(0);

    // Another reference has its own citations, and nobody read them.
    await show(page, /^Immersed boundary methods/);
    await expect(dock(page).getByRole("heading", { name: /^Immersed boundary methods/ })).toBeVisible();
    await expect(fold(page)).toHaveCount(1);
    await expect(fold(page)).toContainText("not read yet");
    await page.reload();
    await show(page, /^Reduced order models/);
    await expect(fold(page)).toContainText("40 of 68");
    expect(asked).toHaveLength(1);

    answers = false;
    await fold(page).getByText("How it is cited", { exact: true }).click();
    await fold(page).getByRole("button", { name: "Read again" }).click();
    await expect(fold(page)).toContainText("It could not be read again, so this is what was read before.");
    await expect(rows(page)).toHaveCount(5);
  } finally {
    await app.close();
  }
});

test("without a DOI or a network it says why, and asks nothing", async ({ page, app }) => {
  await giveDoi(app, "Reduced order models", "10.5555/read.1");
  await openApp(page, app);
  await show(page, /^Reduced order models/);
  await fold(page).getByText("How it is cited", { exact: true }).click();
  await expect(fold(page)).toContainText("There is no network access here.");
  await show(page, /^Immersed boundary methods/);
  await expect(fold(page)).toContainText("needs a DOI");
  await fold(page).getByText("How it is cited", { exact: true }).click();
  await expect(fold(page)).toContainText("This reference has no DOI.");
  await expect(fold(page).getByRole("button")).toHaveCount(0);
});
