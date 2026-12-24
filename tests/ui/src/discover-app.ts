import type { Locator, Page } from "@playwright/test";

/** What the Discover specs share: the parts of the page (discover-search.html, ADR-0074) by their names, and a stand-in for the sources. */
export const results = (page: Page): Locator => page.getByRole("grid", { name: "Works found", exact: true });
/** The rows of the list, without its header. */
export const found = (page: Page): Locator => results(page).locator("tbody tr");
export const dock = (page: Page): Locator => page.getByRole("complementary", { name: "Dock", exact: true });
export const startFrom = (page: Page, name: "A question" | "Works I have" | "Build a search"): Locator =>
  page.getByRole("group", { name: "Start from", exact: true }).getByRole("button", { name, exact: true });
export const search = (page: Page): Locator => page.locator("#go");
export const optionsButton = (page: Page): Locator => page.locator("#opts-b");
export const options = (page: Page): Locator => page.getByRole("group", { name: "Years, sources and limits", exact: true });
export const show = (page: Page, name: string): Locator =>
  page.getByRole("group", { name: "Show", exact: true }).getByRole("button", { name: new RegExp(`^${name} \\d`) });
export const addDialog = (page: Page): Locator => page.getByRole("dialog", { name: "Add to a library" });
export const progress = (page: Page): Locator => page.locator("#prog");

/** The builder: a row by its name ("Concept 1", "Leave out"), its field, and the search as text. */
export const row = (page: Page, name: string): Locator => page.locator("#qb").getByRole("group", { name, exact: true });
export const field = (page: Page, name = "Concept 1"): Locator => page.getByRole("textbox", { name: `Add a term to ${name}`, exact: true });
export async function term(page: Page, text: string, name = "Concept 1"): Promise<void> {
  await field(page, name).fill(text);
  await field(page, name).press("Enter");
}
export async function text(page: Page): Promise<Locator> {
  const box = page.getByRole("textbox", { name: "The search as text" });
  if (!(await box.isVisible())) await page.locator("#qb-fold > summary").click();
  return box;
}
/** Only these sources are asked. */
export async function only(page: Page, ...names: string[]): Promise<void> {
  for (const input of await options(page).getByRole("checkbox").all()) if (await input.isEnabled()) await input.uncheck();
  for (const name of names) await options(page).getByRole("checkbox", { name, exact: true }).check();
}
export async function more(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name }).click();
}
/** The methods the page sends, with their params, in order. */
export function sent(page: Page): { method: string; params: Record<string, unknown> }[] {
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/rpc")) calls.push(request.postDataJSON());
  });
  return calls;
}
export const work = (id: number, refs: number[] = []) => ({
  id: `https://openalex.org/W${id}`,
  doi: `https://doi.org/10.5555/journey.${id}`,
  title: `Journey paper ${id}`,
  publication_year: 2024,
  authorships: [],
  referenced_works: refs.map((ref) => `https://openalex.org/W${ref}`),
});
export const answer = (list: object[], total = list.length) => ({ status: 200, headers: {}, body: JSON.stringify({ meta: { count: total }, results: list }) });
export const KEY = "oa-fixture-key-0123456789";
export const withKey = (app: { call(method: string, params: object): Promise<unknown> }) =>
  app.call("sources.credentials.set", { name: "OPENALEX_API_KEY", credential: { kind: "value", value: KEY } });
