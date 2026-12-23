import { expect, type Page } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

/*
 * T91: the keywords of a reference are its declared labels plus the manual keywords that name it (ADR-0057), new or
 * attached. The Keywords dock list their references, and bibliometrics counts them. Both themes (the two projects).
 */

const NO_KEYWORDS = "Krylov subspace methods in practice"; // thesis, no keywords
const ADAPTIVE = "Adaptive mesh refinement for wave propagation"; // thesis, keywords meshes, solvers

const grid = (page: Page) => page.getByRole("grid", { name: /^References in/ });
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock", exact: true });
const thesisRow = (page: Page, title: string) => grid(page).locator('tr[data-ref^="thesis:"]').filter({ hasText: title });
async function edit(page: Page) {
  await dock(page).getByRole("button", { name: "More for this reference" }).click();
  await page.getByRole("menuitem", { name: /^Edit metadata…/ }).click();
}
type Rpc = { call(method: string, params: object): Promise<unknown> };
const documentsOf = async (app: Rpc, form: string) =>
  ((await app.call("keywords.documents", { libraryId: "thesis", normalForms: [form] })) as { documents: { qualifiedRef: string; title: string; origin: string }[] }).documents;

test("manual keywords, typed or attached, list their references in the Keywords dock and count in bibliometrics", async ({ page, app }) => {
  const heldBefore = await documentsOf(app, "meshe");
  expect(heldBefore.length).toBeGreaterThan(0);
  expect(heldBefore.every((doc) => doc.origin === "declared")).toBe(true);

  await openApp(page, app);
  const row = thesisRow(page, NO_KEYWORDS);
  await row.click();
  await edit(page);
  const dialog = page.getByRole("dialog", { name: "Edit metadata", exact: true });
  const field = dialog.getByRole("combobox", { name: "Keywords", exact: true });
  await field.fill("meshes"); // held by another reference: attached
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  await edit(page);
  await field.fill("weld seam"); // brand new
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();

  // Server: both reach the references that name them, once, with their origin.
  const attached = await documentsOf(app, "meshe");
  expect(attached.length).toBe(heldBefore.length + 1);
  expect(attached.find((doc) => doc.title === NO_KEYWORDS)?.origin).toBe("manual");
  expect((await documentsOf(app, "weld seam")).map((doc) => [doc.title, doc.origin])).toEqual([[NO_KEYWORDS, "manual"]]);

  // The Keywords dock lists them.
  await page.goto(`${app.origin}/index.html#/library/keywords`);
  const table = page.getByRole("main", { name: "Keywords", exact: true }).getByRole("table");
  for (const [label, count, title] of [["weld seam", 1, NO_KEYWORDS], ["meshes", attached.length, NO_KEYWORDS]] as const) {
    await table.locator("tbody tr").filter({ has: page.locator(".cell-title", { hasText: new RegExp(`^${label}$`, "i") }) }).first().click();
    const documents = dock(page).locator("#kd-references");
    await expect(documents.locator("summary .meta")).toHaveText(String(count));
    if (!(await documents.evaluate((element) => (element as HTMLDetailsElement).open))) await documents.locator("summary").click();
    await expect(documents).toContainText(title);
    if (label === "meshes") await expect(documents).toContainText(ADAPTIVE);
  }

  // Bibliometrics: the keyword table counts them (one library, the thesis).
  const tables = (await app.call("library.bibliometrics", { libraryId: "thesis" })) as { byKeyword: { rows: { key: string; count: number }[] } };
  const counts = new Map(tables.byKeyword.rows.map((entry) => [entry.key, entry.count]));
  expect(counts.get("weld seam")).toBe(1);
  expect(counts.get("meshe")).toBe(attached.length);
  await page.goto(`${app.origin}/index.html#/library/bibliometrics`);
  await expect(page.locator("#scope-note")).toContainText("works from");
  await expect(page.getByText(/weld seam/i).first()).toBeVisible();
});
