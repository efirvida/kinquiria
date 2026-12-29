import { expect, type Page } from "@playwright/test";
import { answerWith } from "./answer.ts";
import type { PlaceScreen } from "./place-parity.ts";

const NAME = "campus-cluster";
const FOLDER = { id: "f-1", computer: NAME, path: "/home/blades/scarf-joint", name: "scarf-joint" };
const HOME = "/home/blades";
const SCRIPT = "scripts/mesh_levels.slurm";

const STATES = [
  "rest", "menu-place", "menu-newfile", "file-menu", "new-file", "rename", "changed", "conflict", "not-saved", "too-long", "no-text", "silent", "nothing-open",
  "run-going", "run-waiting", "run-finished", "run-failed", "run-refused", "runs-silent", "menu-run", "run-with", "stop-run",
  "delete-file", "take-out", "choose", "choose-asking", "choose-silent", "choose-missing", "choose-none",
] as const;
type State = (typeof STATES)[number];

/** What the page shows of the file (analysis-folder-page.js). */
export const BATCH_SCRIPT = `#!/bin/bash
#SBATCH --job-name=scarf-mesh
#SBATCH --partition=cpu
#SBATCH --time=04:00:00
#SBATCH --ntasks=48
#SBATCH --output=logs/%x-%j.out

module load openmpi/4.1
source scripts/joint.sh

LEVEL="\${LEVEL:-2}"
make_mesh "$LEVEL"
srun ./solve --case case --level "$LEVEL"
python3 scripts/read_forces.py "logs/$SLURM_JOB_ID"`;

const dir = (path: string) => ({ path, name: path.split("/").at(-1) ?? path, kind: "dir" });
const file = (path: string) => ({ ...dir(path), kind: "file", size: 400 });
const TREE: Record<string, readonly object[]> = {
  "": [dir("case"), dir("logs"), dir("scripts"), file("README.md")],
  scripts: [file("scripts/joint.sh"), file(SCRIPT), file("scripts/read_forces.py")],
};
const today = (hour: number, minute: number, days = 0) => {
  const at = new Date();
  at.setDate(at.getDate() - days);
  at.setHours(hour, minute, 0, 0);
  return at.toISOString();
};
const LINE = `sbatch ${SCRIPT}`;
const run = (id: string, path: string, state: string, at: string, more: object = {}) => ({ id, folder: FOLDER.id, computer: NAME, path, line: LINE, state, at, ...more });
const NUMBER = "11482907";
const RUNS = {
  going: run("going", SCRIPT, "running", today(12, 8), { number: NUMBER, seconds: 4320, line: `LEVEL=2 ${LINE}` }),
  waiting: run("waiting", SCRIPT, "waiting", today(12, 8), { number: NUMBER, reason: "Priority" }),
  refused: run("refused", SCRIPT, "failed", today(12, 8), { seconds: 1, exitCode: 1, why: "script" }),
  finished: run("finished", "scripts/read_forces.py", "finished", today(11, 40), { seconds: 41, line: "python3 scripts/read_forces.py logs/11479210" }),
  failed: run("failed", "scripts/joint.sh", "failed", today(18, 20, 1), { seconds: 2, exitCode: 3, why: "script", line: "bash scripts/joint.sh" }),
};
const PRINTED: Record<string, string> = {
  going: "level 1: 12 400 elements\nlevel 2: 48 900 elements\n",
  finished: "mean thrust: 2 184 kN\nwritten: forces.csv\n",
  failed: "joint.sh: line 12: mesh.conf: No such file or directory\n",
  refused: "sbatch: error: Batch job submission failed: Invalid account or account/partition combination specified\n",
};
/** What was run, in each state of the page that shows it. */
const ranIn = (state: State): readonly object[] => {
  if (!/^(run-(going|waiting|finished|failed|refused)|runs-silent)$/.test(state)) return [];
  const first = state === "run-waiting" ? RUNS.waiting : state === "run-refused" ? RUNS.refused : RUNS.going;
  return [first, RUNS.finished, RUNS.failed];
};
class Refused extends Error {
  readonly code = "rejected";
}
const never = () => new Promise<never>(() => undefined);

/** What is behind these answers is tested in the server, against a stand-in cluster (far-folders.test.ts). */
async function answerFolders(page: Page, state: State): Promise<void> {
  let writes = 0;
  await answerWith(page, (method, params) => {
    const silent = () => {
      throw new Refused(`${NAME} does not answer.`);
    };
    switch (method) {
      case "folders.list":
        return { folders: [FOLDER], computers: state === "choose-none" ? [] : [NAME, "lab-tower"] };
      case "folders.tree":
        return state === "silent" ? silent() : { entries: TREE[String(params.dir ?? "")] ?? [] };
      case "folders.read": {
        const base = { path: params.path, candidates: ["text"], bytes: 400, revision: `r${writes}`, modified: "2026-12-29T10:00:00.000Z" };
        if (state === "no-text") return { ...base, format: "binary", facts: {} };
        const long = state === "too-long" ? { limit: { mode: "read-only", reason: "This file is only to read here." } } : {};
        return { ...base, format: "text", facts: {}, encoding: "utf-8", content: { text: BATCH_SCRIPT }, ...long };
      }
      case "folders.write":
        if (state === "not-saved") return silent();
        writes += 1;
        if (state === "conflict") throw Object.assign(new Refused("It changed."), { code: "conflict", data: { revision: "r1" } });
        return { revision: `r${writes}` };
      case "folders.line":
        return { line: state === "run-with" ? `LEVEL=3 sbatch --time=08:00:00 ${SCRIPT}` : LINE };
      case "folders.runs":
        // The mockup draws the question over the page with nothing run; here there is one to stop.
        return { runs: state === "stop-run" ? [RUNS.going] : ranIn(state), ...(state === "runs-silent" ? { silent: `${NAME} does not answer.` } : {}) };
      case "folders.printed":
        return { printed: PRINTED[String(params.run)] ?? "", errors: "" };
      case "folders.look":
        if (state === "choose-asking") return never();
        if (state === "choose-silent") return silent();
        if (String(params.path).endsWith("/scarf")) throw new Refused(`There is no such folder on ${NAME}.`);
        return { path: HOME, above: "/home", folders: ["cohesive-fit", "mesh-study", "scarf-joint", "tools"] };
      default:
        return undefined;
    }
  });
}

const side = (page: Page) => page.getByRole("complementary", { name: "Analysis side panel" });
export const farTree = (page: Page, name: string) => side(page).getByRole("treeitem", { name, exact: true });
/** Chooses a row of the menu of the place. */
export async function place(page: Page, row: string | RegExp): Promise<void> {
  await side(page).locator(".an-place").click();
  await page.getByRole("menu", { name: "Where the analysis is" }).getByRole(typeof row === "string" && row.endsWith("…") ? "menuitem" : "menuitemradio", { name: row }).click();
}

async function drive(page: Page, state: State): Promise<void> {
  if (state === "silent") return expect(side(page).getByRole("alert")).toBeVisible();
  await expect(farTree(page, "scripts")).toBeVisible();
  await farTree(page, "scripts").click();
  if (state !== "nothing-open") {
    await farTree(page, "mesh_levels.slurm").click();
    await expect(state === "no-text" ? page.getByText("This file is not a text") : page.locator(".monaco-editor").first()).toBeVisible();
  } else await expect(farTree(page, "mesh_levels.slurm")).toBeVisible();
  const fileMenu = async (row?: string) => {
    await farTree(page, "joint.sh").click({ button: "right" });
    if (row !== undefined) await page.getByRole("menuitem", { name: row }).click();
  };
  switch (state) {
    case "menu-place":
      return side(page).locator(".an-place").click();
    case "run-finished":
      return page.getByRole("region", { name: "Runs" }).getByRole("button", { name: /^read_forces/ }).click();
    case "run-failed":
      return page.getByRole("region", { name: "Runs" }).getByRole("button", { name: /^joint/ }).click();
    case "menu-run":
      return page.getByRole("button", { name: "Ways to run" }).click();
    case "run-with":
      await page.getByRole("button", { name: "Ways to run" }).click();
      return page.getByRole("menuitem", { name: "Run with…" }).click();
    case "stop-run":
      return page.getByRole("button", { name: "Stop…" }).click();
    case "menu-newfile":
      return side(page).getByRole("button", { name: "New", exact: true }).click();
    case "file-menu":
      return fileMenu();
    case "new-file":
      return fileMenu("New file…");
    case "rename":
      return fileMenu("Rename…");
    case "delete-file":
      return fileMenu("Delete…");
    case "take-out":
      return place(page, "Take scarf-joint out of the list…");
    case "changed":
    case "conflict":
    case "not-saved":
      await page.locator(".monaco-editor .view-line").first().click();
      await page.keyboard.press("Control+End");
      await page.keyboard.type(" ");
      if (state === "changed") return expect(page.getByRole("button", { name: "Save" })).toBeVisible();
      await page.keyboard.press("Control+s");
      return expect(page.getByRole("main").getByRole("alert")).toBeVisible();
    case "choose":
    case "choose-asking":
    case "choose-silent":
    case "choose-missing":
    case "choose-none": {
      await place(page, "A folder of another computer…");
      const asked = page.getByRole("dialog", { name: "Work in a folder of another computer" });
      await expect(asked).toBeVisible();
      if (state === "choose" || state === "choose-missing") await expect(asked.getByRole("button", { name: "mesh-study" })).toBeVisible();
      if (state !== "choose-missing") return;
      await asked.getByRole("textbox", { name: "Folder" }).fill(`${HOME}/scarf`);
      await page.keyboard.press("Enter");
      return expect(asked.getByRole("alert")).toBeVisible();
    }
  }
}

export const FAR_FOLDER_SCREENS: readonly PlaceScreen[] = STATES.map((state) => ({
  screen: state === "rest" ? "far folder" : `far folder ${state}`,
  page: "far folder",
  mockup: "analysis-folder.html",
  mockupHash: state === "rest" ? "" : `#${state}`,
  route: "#/notebook",
  seed: () => Promise.resolve(),
  async open(page: Page) {
    await answerFolders(page, state);
    await page.evaluate((id) => localStorage.setItem("kinquiria.analysis.place", id), FOLDER.id);
    // It was read before the answers above were in their place.
    await page.reload();
    await drive(page, state);
  },
}));
