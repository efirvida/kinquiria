import { expect, type Page } from "@playwright/test";
import { askInDock, askThere, dock, notebookAgent } from "./analysis-parity.ts";
import { answerWith } from "./answer.ts";
import { answerComputers } from "./computers-parity.ts";
import { answerFolders, FOLDER, farTree } from "./far-folder-parity.ts";
import { FIT } from "./notebook-parity.ts";
import type { PlaceScreen } from "./place-parity.ts";

/**
 * A notebook in a folder of another computer (ADR-0108, decision 14; notebook.html#far). What is behind these answers is tested in the
 * server, against a stand-in cluster (far-notebooks.test.ts).
 */
const STATES = ["far", "far-where", "far-new", "far-start", "far-asks", "far-waiting", "far-silent", "far-ended", "far-no-python", "far-agent", "far-ask"] as const;
type State = (typeof STATES)[number];

const NAME = "fatigue-sn-fit.ipynb";
const ASKS = { queue: "cpu", maxSeconds: 7200, cores: 4, memoryGb: 8, gpus: 0 };
const VARIABLES = [
  ["ax", "Axes", "1 plot"], ["b", "float64", "-0.0878"], ["coupons", "DataFrame", "48 × 7"], ["logA", "float64", "2.1002"],
  ["logN", "Series", "46"], ["n", "ndarray", "(50,)"], ["r2", "float64", "0.8832"], ["valid", "DataFrame", "46 × 7"],
].map(([name, type, summary]) => ({ name, type, summary, size: 8 }));
/** The states in which no cell has run there yet. */
const isNew = (state: State) => ["far-new", "far-start", "far-waiting", "far-no-python"].includes(state);

function notebookIn(state: State) {
  const { cells, ...rest } = structuredClone(FIT) as { cells: { cell_type: string; outputs?: unknown[]; execution_count?: number | null; metadata: object }[] };
  const mine = cells.slice(0, -1);
  if (isNew(state)) for (const cell of mine) if (cell.cell_type === "code") Object.assign(cell, { outputs: [], execution_count: null, metadata: {} });
  return { ...rest, cells: mine };
}

/** What could be kept of it: its figures and its tables. */
const candidatesIn = (state: State) =>
  notebookIn(state).cells.flatMap(({ outputs = [] }, cellIndex) =>
    outputs.flatMap((one, output) => {
      const { data = {} } = one as { data?: Record<string, unknown> };
      const kind = "image/png" in data || "image/svg+xml" in data ? "figure" : "text/html" in data ? "table" : undefined;
      return kind === undefined ? [] : [{ cellIndex, output, kind, file: `fatigue-sn-fit-cell-${cellIndex + 1}-output-${output + 1}`, mime: "image/png", bytes: 100, hash: "sha256:1" }];
    }),
  );

function kernelIn(state: State) {
  const at = (hour: number, minute: number) => {
    const day = new Date();
    day.setHours(hour, minute, 0, 0);
    return day.toISOString();
  };
  const computer = FOLDER.computer;
  if (state === "far-start") return { available: false, reason: "nothing was asked of the queue yet", asksFirst: true, computer };
  const there = { available: true, language: "python", computer, idleSeconds: 1800 };
  if (state === "far-new") return { ...there, running: false };
  if (state === "far-no-python") return { ...there, running: false, missingPackage: "ipykernel" };
  if (state === "far-waiting") return { ...there, running: true, waitsFor: "Priority" };
  if (state === "far-ended") return { ...there, running: false, ended: true, stoppedAfterSeconds: 1800 };
  return { ...there, running: true, python: "3.12.4", startedAt: at(11, 2), ...(state === "far-silent" ? { awaySince: at(13, 20) } : {}) };
}

async function answerNotebooks(page: Page, state: State): Promise<void> {
  await answerComputers(page, "script");
  await answerFolders(page, "rest");
  await answerWith(page, (method, params) => {
    if (method === "folders.tree") {
      const entry = (name: string, kind: string) => ({ path: name, name, kind, ...(kind === "file" ? { size: 400 } : {}) });
      return { entries: [...["case", "data", "logs", "scripts"].map((name) => entry(name, "dir")), entry(NAME, "file"), entry("README.md", "file")] };
    }
    if (method === "folders.session") return { queued: true, ...(state === "far-start" ? {} : { asks: ASKS }) };
    if (method !== "folders.python") return undefined;
    switch (params.method) {
      case "notebook.read":
        return { path: NAME, revision: "sha256:1", notebook: notebookIn(state), kernel: kernelIn(state) };
      case "notebook.artifacts":
        return { artifacts: [], candidates: candidatesIn(state) };
      case "notebook.save":
        return { revision: "sha256:1" };
      case "notebook.variables":
        return { running: !isNew(state), variables: isNew(state) || state === "far-ended" ? [] : VARIABLES };
      case "notebook.run":
        return { runId: "r-1" };
      default:
        return undefined;
    }
  });
}

async function drive(page: Page, state: State): Promise<void> {
  await farTree(page, NAME).click();
  const main = page.getByRole("main", { name: "Notebook fatigue-sn-fit" });
  await expect(main.getByRole("toolbar", { name: "Notebook actions" })).toBeVisible();
  if (!isNew(state) && state !== "far-ended") await expect(dock(page).getByRole("row")).toHaveCount(VARIABLES.length + 1);
  const cell = main.getByRole("region", { name: /^Code cell/ });
  // The mockup opens with its second code cell chosen, at the top.
  if (!isNew(state)) await cell.nth(1).click({ position: { x: 5, y: 5 } });
  if (state === "far-waiting") {
    await cell.first().getByRole("button", { name: "Run cell" }).click();
    await expect(page.getByText("Python waits in the queue")).toBeVisible();
  } else if (state === "far-start") await main.getByRole("button", { name: "Run all" }).click();
  else if (state === "far-where" || state === "far-asks") {
    await main.getByRole("button", { name: /campus-cluster · idle/ }).click();
    if (state === "far-asks") await page.getByRole("menuitem", { name: "What it asks for…" }).click();
  }
  if (state === "far-start" || state === "far-asks") await expect(page.getByRole("dialog").getByText("cpu: up to 4 days", { exact: false })).toBeVisible();
  if (state === "far-agent" || state === "far-ask") {
    await askInDock(page, "What does it do?");
    await expect(dock(page).getByText("The fit gives b")).toBeVisible();
    if (state === "far-ask") await expect(dock(page).getByRole("button", { name: "Allow" })).toBeVisible();
  }
}

export const FAR_NOTEBOOK_SCREENS: readonly PlaceScreen[] = STATES.map((state) => ({
  screen: state === "far" ? "far notebook" : `far notebook ${state.slice(4)}`,
  page: "far notebook",
  mockup: "notebook.html",
  mockupHash: `#${state}`,
  route: "#/notebook",
  ...(state === "far-agent" || state === "far-ask" ? { script: notebookAgent(state === "far-ask" ? askThere({ folder: FOLDER.id, computer: FOLDER.computer, path: FOLDER.path }).cell : undefined) } : {}),
  seed: () => Promise.resolve(),
  async open(page: Page) {
    await answerNotebooks(page, state);
    await page.evaluate((id) => localStorage.setItem("kinquiria.analysis.place", id), FOLDER.id);
    await page.reload();
    await drive(page, state);
  },
}));
