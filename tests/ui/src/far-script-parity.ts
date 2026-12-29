import { expect, type Page } from "@playwright/test";
import { askInDock, askThere, consoleOf, dock, menu, notebookAgent } from "./analysis-parity.ts";
import { answerWith } from "./answer.ts";
import { answerComputers } from "./computers-parity.ts";
import { answerFolders, FOLDER, farTree } from "./far-folder-parity.ts";
import { SCRIPT } from "./notebook-parity.ts";
import type { PlaceScreen } from "./place-parity.ts";

/**
 * A script in a folder of another computer (ADR-0108, decision 14; analysis.html#far). What is behind these answers is tested in the
 * server, against a stand-in cluster (far-notebooks.test.ts).
 */
const STATES = ["far", "far-run", "far-where", "far-new", "far-waiting", "far-tabs", "far-agent", "far-ask"] as const;
type State = (typeof STATES)[number];

const NAME = "fit_sn.py";
const FIGURE = '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="200" fill="none" stroke="#222"><path d="M40 10v160h310"/><path d="M50 30L340 150" stroke-width="2"/></svg>';
const VARIABLES = [
  ["b", "float64", "-0.0878"], ["coupons", "DataFrame", "48 × 7"], ["logA", "float64", "2.1002"],
  ["n", "ndarray", "(50,)"], ["r2", "float64", "0.8832"], ["valid", "DataFrame", "46 × 7"],
].map(([name, type, summary]) => ({ name, type, summary, size: 8 }));
const at = (hour: number, minute: number) => {
  const day = new Date();
  day.setHours(hour, minute, 0, 0);
  return day.toISOString();
};
const printed = (text: string) => ({ output_type: "stream", name: "stdout", text });
const LINES = { id: "e-1", console: "1", kind: "lines", path: NAME, from: 10, to: 15, at: at(11, 42) };
const RAN = [
  { ...LINES, status: "ok", seconds: 1.2, outputs: [printed("b = -0.088   A = 126.0 MPa   R2 = 0.883\n"), { output_type: "display_data", metadata: {}, data: { "image/svg+xml": FIGURE, "text/plain": "<Figure size 640x480 with 1 Axes>" } }] },
  { id: "e-2", console: "1", kind: "typed", source: 'valid["batch"].value_counts()', at: at(11, 43), status: "ok", seconds: 0.1, outputs: [printed("batch\nB1    16\nB3    16\nB2    14\nName: count, dtype: int64\n")] },
];
const isNew = (state: State) => state === "far-new" || state === "far-waiting";

function consoleIn(state: State) {
  const there = { available: true, language: "python", computer: FOLDER.computer, idleSeconds: 1800 };
  const kernel =
    state === "far-new"
      ? { ...there, running: false }
      : state === "far-waiting"
        ? { ...there, running: true, waitsFor: "Priority" }
        : { ...there, running: true, python: "3.12.4", startedAt: at(11, 2) };
  return { entries: state === "far-new" ? [] : state === "far-waiting" ? [{ ...LINES, status: "running", runId: "r-1", outputs: [] }] : RAN, kernel };
}

async function answerScripts(page: Page, state: State): Promise<void> {
  await answerComputers(page, "script");
  await answerFolders(page, "rest");
  await answerWith(page, (method, params) => {
    switch (method) {
      case "folders.tree": {
        const entry = (name: string, kind: string) => ({ path: name, name, kind, ...(kind === "file" ? { size: 400 } : {}) });
        return { entries: [...["case", "data", "logs", "scripts"].map((name) => entry(name, "dir")), entry(NAME, "file"), entry("README.md", "file")] };
      }
      case "folders.read":
        return { path: NAME, candidates: ["text"], bytes: 800, revision: "r0", modified: at(10, 0), format: "text", facts: {}, encoding: "utf-8", content: { text: SCRIPT } };
      case "folders.line":
        return { line: `python3 ${NAME}` };
      case "folders.runs":
        return { runs: state === "far-tabs" ? [{ id: "p-1", folder: FOLDER.id, computer: FOLDER.computer, path: NAME, line: `python3 ${NAME}`, state: "finished", at: at(11, 40), seconds: 41 }] : [] };
      case "folders.session":
        return { queued: true, asks: { queue: "cpu", maxSeconds: 7200, cores: 4, memoryGb: 8, gpus: 0 } };
      case "folders.python":
        if (params.method === "console.read") return consoleIn(state);
        if (params.method === "console.variables") return { running: !isNew(state), variables: isNew(state) ? [] : VARIABLES };
        return undefined;
      default:
        return undefined;
    }
  });
}

async function drive(page: Page, state: State): Promise<void> {
  await farTree(page, NAME).click();
  await expect(consoleOf(page)).toBeVisible();
  await expect(page.locator(".monaco-editor").first()).toBeVisible();
  if (!isNew(state)) await expect(dock(page).getByRole("row")).toHaveCount(VARIABLES.length + 1);
  // The caret is in the fit.
  await page.getByRole("textbox", { name: NAME }).press("Control+Home");
  for (let line = 1; line < 14; line++) await page.keyboard.press("ArrowDown");
  await expect(page.locator(".an-is-cell").first()).toBeVisible();
  if (state === "far-run") await menu(page, "Ways to run");
  else if (state === "far-where") await menu(page, "Where this runs");
  else if (state === "far-tabs") {
    await page.getByRole("button", { name: "Terminal" }).click();
    await page.getByRole("tab", { name: "Console" }).click();
    await expect(consoleOf(page)).toBeVisible();
  }
  if (state === "far-agent" || state === "far-ask") {
    await askInDock(page, "What does it do?");
    await expect(dock(page).getByText("The fit gives b")).toBeVisible();
    if (state === "far-ask") await expect(dock(page).getByRole("button", { name: "Allow" })).toBeVisible();
  }
}

export const FAR_SCRIPT_SCREENS: readonly PlaceScreen[] = STATES.map((state) => ({
  screen: state === "far" ? "far script" : `far script ${state.slice(4)}`,
  page: "far script",
  mockup: "analysis.html",
  mockupHash: `#${state}`,
  route: "#/notebook",
  ...(state === "far-agent" || state === "far-ask" ? { script: notebookAgent(state === "far-ask" ? askThere({ folder: FOLDER.id, computer: FOLDER.computer, path: FOLDER.path }).line : undefined) } : {}),
  seed: () => Promise.resolve(),
  async open(page: Page) {
    await answerScripts(page, state);
    await page.evaluate((id) => localStorage.setItem("kinquiria.analysis.place", id), FOLDER.id);
    await page.reload();
    await drive(page, state);
  },
}));
