import { expect, type Page } from "@playwright/test";
import type { LibraryApp } from "./library-app.ts";
import type { PlaceScreen } from "./place-parity.ts";
import { seedKeptResults } from "./kept-results-parity.ts";

const today = (): string => {
  const day = new Date();
  day.setHours(11, 52, 0, 0);
  return day.toISOString();
};
type Says = "mail" | "folder" | "key" | "licensed" | "open" | "theirs";
const file = (path: string, bytes: number, goes = true, ...says: Says[]) => ({ path, bytes, goes, says });
const some = (count: number, bytes: number, name: string) => Array.from({ length: count }, (_, n) => file(`${name}-${n + 1}`, Math.round(bytes / count)));

/** The package of deposit.html: two of three data files, four of code, five results. */
const PARTS = [
  { id: "data", goes: true, files: [file("data/coupons.csv", 23_000), file("data/loads.csv", 18_000), file("data/operators.csv", 2_000, false, "mail")] },
  { id: "code", goes: true, files: [file("bootstrap.py", 2_000), file("clean_coupons.py", 3_000, true, "folder"), file("fatigue-sn-fit.ipynb", 88_000), file("fit_sn.py", 3_000)] },
  { id: "results", goes: true, files: some(5, 210_000, "result") },
  { id: "environment", goes: true, files: [], name: "fatigue-fe" },
  { id: "plan", goes: true, files: [], at: "2026-11-03T12:00:00.000Z" },
  {
    id: "references",
    goes: true,
    references: 14,
    passages: 32,
    files: [
      { ...file("references/articles/okonkwo2019.pdf", 2_100_000, false, "theirs"), title: "Fatigue life of bonded composite joints under spectrum loading" },
      { ...file("references/articles/tanaka2021.pdf", 1_400_000, false, "open"), title: "Load sequence effects in adhesive joints" },
      { ...file("references/articles/lind2022.pdf", 1_200_000, false, "licensed"), title: "Moisture and the fatigue of bonded joints" },
    ],
  },
  { id: "manuscript", goes: false, files: some(6, 1_200_000, "section") },
  { id: "other", goes: false, files: some(3, 4_800_000, "other") },
];
const LACKS = [
  { what: "description" },
  { what: "dataLicence" },
  { what: "reads", path: "bootstrap.py", reads: "data/seeds.csv" },
  { what: "says", path: "clean_coupons.py", says: "folder" },
  { what: "oldData", title: "Interval of the slope", data: ["data/coupons.csv"] },
  { what: "notSame", count: 2, of: 5 },
];
const WHOLE = "The data, the code and the results of this study are";
const read = (more: object = {}) => ({
  title: "Blade fatigue study",
  description: "",
  dataLicence: "",
  codeLicence: "MIT",
  way: "open",
  place: "",
  reason: "",
  people: [
    { name: "Eduardo Firvida", orcid: "0000-0002-1825-0097", roles: ["conceptualization", "formal-analysis", "software", "writing-original-draft"] },
    { name: "Ana Marín", orcid: "", roles: ["investigation", "resources"] },
  ],
  parts: PARTS,
  lacks: LACKS,
  statements: { availability: "", contributions: "Eduardo Firvida: Conceptualization, Formal analysis, Software, Writing – original draft. Ana Marín: Investigation, Resources." },
  manuscripts: ["main.tex"],
  main: "main.tex",
  ...more,
});
const PLACE = "https://doi.org/10.5281/zenodo.1234567";
const READY = {
  lacks: [],
  description: "Fatigue tests of 48 bonded coupons in three batches, and the fit of their lives.",
  dataLicence: "CC-BY-4.0",
  place: PLACE,
  statements: {
    ...read().statements,
    availability: `${WHOLE} openly available at ${PLACE}. The data are under the licence Creative Commons Attribution 4.0 International. The code is under the licence MIT License.`,
  },
};
const MADE = { at: today(), folder: ".kinquiria/deposit/blade-fatigue-study", zip: ".kinquiria/deposit/blade-fatigue-study.zip", files: 13, bytes: 352_000 };
const REASON = "They have the names of the operators.";
export const DEPOSITS = {
  draft: read(),
  files: read(),
  articles: read(),
  person: read(),
  put: read(),
  request: read({ way: "request", reason: REASON, statements: { ...read().statements, availability: `${WHOLE} available from the authors on request. ${REASON}` } }),
  making: read({ making: { done: 5, of: 13 } }),
  made: read({ ...READY, made: MADE }),
  changed: read({ ...READY, made: { ...MADE, changed: true } }),
  failed: read({ failed: { at: today(), problem: "It does not fit on this disk: it needs 3.4 GB free." } }),
  empty: read({ parts: [], lacks: [], people: [], manuscripts: [] }),
} as const;
export type DepositState = keyof typeof DEPOSITS;

/** The page is given the package of the mockup; what makes one is tested in the server (deposit.test.ts). */
export async function answerDeposit(page: Page, state: DepositState): Promise<void> {
  await page.route("**/rpc", async (route) => {
    const { method } = route.request().postDataJSON() as { method: string };
    if (!method.startsWith("deposit.")) return route.fallback();
    const answer = method === "deposit.read" ? DEPOSITS[state] : method === "deposit.statement.put" ? { path: "main.tex", proposalId: "P-1" } : {};
    const response = await route.fetch({ postData: JSON.stringify({ ...route.request().postDataJSON(), method: "app.info", params: {} }) });
    await route.fulfill({ response, json: { ...(await response.json()), result: answer } });
  });
}

async function openDeposit(page: Page, state: DepositState): Promise<void> {
  const main = page.getByRole("main", { name: "Package to deposit" });
  await expect(main.getByRole("status").first()).not.toBeEmpty();
  if (state === "files") {
    await main.getByRole("button", { name: "Files: Data" }).click();
    await expect(main.getByRole("checkbox", { name: "data/operators.csv" })).toBeVisible();
  } else if (state === "articles") {
    await main.getByRole("button", { name: "Files: References" }).click();
  } else if (state === "person") {
    await main.getByRole("button", { name: "Change Eduardo Firvida" }).click();
    await expect(main.getByRole("group", { name: "What they did" })).toBeVisible();
  } else if (state === "put") {
    await main.getByRole("button", { name: "Put in the manuscript: Author contributions" }).click();
    await expect(main.getByText("Suggested in main.tex")).toBeVisible();
  }
  const at = state === "person" ? "Who did what" : state === "put" || state === "request" ? "What the manuscript says" : undefined;
  if (at !== undefined) await main.getByRole("region", { name: at }).evaluate((region) => region.scrollIntoView());
}

export const DEPOSIT_SCREENS: readonly PlaceScreen[] = (Object.keys(DEPOSITS) as DepositState[]).map((state) => ({
  screen: state === "draft" ? "deposit" : `deposit ${state}`,
  page: "deposit",
  mockup: "deposit.html",
  mockupHash: state === "draft" ? "" : `#${state}`,
  route: "#/deposit",
  seed: (app: LibraryApp) => seedKeptResults(app),
  async open(page) {
    await answerDeposit(page, state);
    // It was read before the answers above were in their place.
    await page.reload();
    await openDeposit(page, state);
  },
}));
