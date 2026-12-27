import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import type { LibraryApp } from "./library-app.ts";
import type { PlaceScreen } from "./place-parity.ts";

type Outcome = "same" | "different" | "absent";
type Result = { id: string; title: string; path: string; type: "figure" | "table"; keptAt: string; outcome?: Outcome; values?: number; changed?: number; most?: number; otherVersions?: true; oldData?: string[] };
type Analysis = { path: string; state: string; results: Result[]; seconds?: number; error?: string; cell?: number };

const KEPT = ".kinquiria/kept-outputs/files";
const at = (): string => {
  const day = new Date();
  day.setHours(11, 52, 0, 0);
  return day.toISOString();
};
const result = (id: string, type: Result["type"], title: string, more: Partial<Result> = {}): Result => ({ id, type, title, path: `${KEPT}/${id}.${type === "table" ? "csv" : "svg"}`, keptAt: "2026-12-14T10:00:00.000Z", ...more });

/** The run of analysis-results.html: four analyses and five kept results. */
const RUN: Analysis[] = [
  { path: "bootstrap.py", state: "ok", seconds: 9.2, results: [result("interval", "table", "Interval of the slope", { outcome: "different", values: 6, changed: 2, most: 0.0104 })] },
  { path: "clean_coupons.py", state: "ok", seconds: 2, results: [] },
  {
    path: "fatigue-sn-fit.ipynb", state: "failed", seconds: 2.1, cell: 6, error: "NameError: name 'valid_b2' is not defined",
    results: [result("curve", "figure", "S-N curve of the 46 coupons", { outcome: "different", otherVersions: true, oldData: ["data/coupons.csv"] }), result("curve-b2", "figure", "S-N curve of batch B2", { outcome: "absent" })],
  },
  { path: "fit_sn.py", state: "ok", seconds: 4, results: [result("coefficients", "table", "Coefficients of the fit", { outcome: "same" }), result("residuals", "figure", "Residuals of the fit", { outcome: "same" })] },
];
/** The first `done` as they ended, and the others with nothing known of what comes out. */
const partly = (state: string, done = 0): Analysis[] =>
  RUN.map((one, index) => (index < done ? one : { path: one.path, state, results: one.results.map(({ id, type, title }) => result(id, type, title)) }));
const LEFT = { older: 2, others: 1 };
const read = (last?: object, more: object = {}) => ({ analyses: partly("waiting"), left: LEFT, ...(last === undefined ? {} : { last: { at: at(), environment: "fatigue-fe", ...last } }), ...more });

const DONE = read({ state: "done", seconds: 17.2, analyses: RUN });
export const KEPT_RESULTS = {
  done: DONE,
  first: read(),
  running: read({ state: "running", analyses: partly("waiting", 1).map((one, index) => (index === 1 ? { ...one, state: "running" } : one)) }),
  same: read({ state: "done", seconds: 17.2, analyses: [RUN[3]!] }, { analyses: [partly("waiting")[3]!] }),
  stopped: read({ state: "stopped", seconds: 9, analyses: partly("skipped", 1) }),
  closed: read({ state: "closed", analyses: partly("skipped", 1) }),
  failed: read({ state: "failed", problem: "The analyses run in a copy of the project, and it does not fit on this disk: it needs 3.4 GB free.", analyses: partly("waiting") }),
  empty: { analyses: [], left: { older: 0, others: 0 }, reason: "none" },
  "no-environment": read(undefined, { reason: "none" }),
  table: DONE,
  picture: DONE,
} as const;
export type KeptResultsState = keyof typeof KEPT_RESULTS;

const curve = (end: number) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><path d="M40 12V150H306" fill="none" stroke="#888"/><path d="M48 28L300 ${end}" stroke="#b4541a" stroke-width="2" fill="none"/></svg>`;
const cells = (...row: (string | [string, string])[]) => ({ cells: row.map((one) => (typeof one === "string" ? { text: one } : { was: one[0], text: one[1] })) });
const OTHER = {
  csv: { table: { header: ["term", "estimate", "low", "high"], numbers: [false, true, true, true], total: 2, rows: [cells("b", "-0.088", ["-0.097", "-0.096"], "-0.079"), cells("log A", "2.100", "2.056", ["2.146", "2.148"])] } },
  svg: { picture: { mime: "image/svg+xml", base64: Buffer.from(curve(141)).toString("base64") } },
};

/** The page is given the run of the mockup; what makes one is tested in the server (results-check.test.ts). `asked` gets every method of the check that is called. */
export async function answerKeptResults(page: Page, state: () => KeptResultsState, asked: string[] = []): Promise<void> {
  await page.route("**/rpc", async (route) => {
    const { method, params } = route.request().postDataJSON() as { method: string; params: { path?: string } };
    if (!method.startsWith("results.check.")) return route.fallback();
    asked.push(method);
    const answer = { "results.check.read": () => KEPT_RESULTS[state()], "results.check.other": () => OTHER[params.path!.endsWith(".csv") ? "csv" : "svg"], "results.check.start": () => ({ started: true }), "results.check.stop": () => ({}) }[method]!();
    const response = await route.fetch({ postData: JSON.stringify({ ...route.request().postDataJSON(), method: "app.info", params: {} }) });
    await route.fulfill({ response, json: { ...(await response.json()), result: answer } });
  });
}

/** The documents the side panel of the mockup lists, and the picture that was kept. */
export async function seedKeptResults(app: LibraryApp): Promise<void> {
  const { projectDir } = app.fixture;
  for (const name of ["fit_sn.py", "clean_coupons.py", "bootstrap.py"]) await writeFile(join(projectDir, name), "print(1)\n");
  const folder = join(projectDir, KEPT);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "curve.svg"), curve(128));
}

export async function openKeptResults(page: Page, state: KeptResultsState): Promise<void> {
  const main = page.getByRole("main", { name: "Kept results" });
  await expect(main.getByRole("status")).not.toBeEmpty();
  if (state === "table") {
    await main.getByRole("button", { name: "See both: Interval of the slope" }).click();
    await expect(main.getByRole("table")).toBeVisible();
  } else if (state === "picture") {
    await main.getByRole("button", { name: "See both: S-N curve of the 46 coupons" }).click();
    await expect(main.getByRole("figure").getByRole("img")).toHaveCount(2);
  }
}

export const KEPT_RESULTS_SCREENS: readonly PlaceScreen[] = (Object.keys(KEPT_RESULTS) as KeptResultsState[]).map((state) => ({
  screen: state === "done" ? "kept-results" : `kept-results ${state}`,
  page: "kept-results",
  mockup: "analysis-results.html",
  mockupHash: state === "done" ? "" : `#${state}`,
  route: "#/kept-results",
  seed: seedKeptResults,
  async open(page) {
    await answerKeptResults(page, () => state);
    // It was read before the answers above were in their place.
    await page.reload();
    await openKeptResults(page, state);
  },
}));
