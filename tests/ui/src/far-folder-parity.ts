import { slurmWords } from "../../../packages/workbench-server/dist/places/slurm-words.js";
import { expect, type Page } from "@playwright/test";
import { answerWith, holdEvents, tellPage } from "./answer.ts";
import type { PlaceScreen } from "./place-parity.ts";

const NAME = "campus-cluster";
export const FOLDER = { id: "f-1", computer: NAME, path: "/home/blades/scarf-joint", name: "scarf-joint", modules: ["openmpi/4.1.4", "python/3.12"], before: "" };
const MODULES: Readonly<Record<string, readonly string[]>> = {
  "modules-empty": [],
  "modules-asking": [],
  "modules-none": [],
  "modules-good": ["openfoam/v2312"],
  "modules-bad": ["hdf5/1.14.0"],
};
const HOME = "/home/blades";
const COLAB = "Google Colab";
const OF_COLAB = { ...FOLDER, id: "f-2", computer: COLAB, path: "/content", name: "content", modules: [] };
const card = (name: string) => ({ name, cores: 0, memoryGb: 0, gpus: 1 });
const MACHINES = [{ computer: COLAB, kinds: [{ name: "CPU", cores: 2, memoryGb: 12, gpus: 0 }, card("T4"), card("L4"), card("A100")] }];
const inColab = (state: State) => /^(colab-|give-back)/.test(state);
const withColab = (state: State) => inColab(state) || state.startsWith("choose-colab");
const SCRIPT = "scripts/mesh_levels.slurm";

const STATES = [
  "rest", "menu-place", "place-stays", "menu-newfile", "file-menu", "new-file", "rename", "changed", "conflict", "not-saved", "too-long", "no-text", "table", "picture", "opening", "large", "opening-large", "silent", "nothing-open",
  "run-going", "run-waiting", "run-finished", "run-failed", "run-refused", "runs-silent", "menu-run", "run-with", "stop-run",
  "terminal", "terminal-asking", "terminal-ended", "terminal-runs",
  "new-batch", "script-options", "script-queues", "script-modules", "script-refused",
  "modules", "modules-empty", "modules-find", "modules-asking", "modules-good", "modules-bad", "modules-none",
  "copy", "copy-folder", "copy-asking", "copy-going", "copy-other", "copied",
  "delete-file", "take-out", "choose", "choose-asking", "choose-silent", "choose-missing", "choose-none",
  "choose-colab", "choose-colab-asking", "colab-place", "colab-ended", "give-back", "copy-there", "copy-there-going", "copy-there-other",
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
/** The file that is open in its viewer (analysis-folder-page.js). */
const SEEN: Readonly<Record<string, string>> = { table: "forces.csv", opening: "forces.csv", large: "forces.csv", "opening-large": "forces.csv", picture: "wake.svg" };
const FORCES = "time_s,thrust_kn,torque_knm\n0.0,2184,18420\n0.5,2191,18466\n1.0,2203,18531\n1.5,2198,18507\n2.0,2187,18442\n2.5,2179,18395\n";
const WAKE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" width="640" height="420"><path d="M70 30v330h540" fill="none" stroke="black" stroke-width="1.5"/><path d="M70 300C180 290 240 90 330 90S480 290 610 300" fill="none" stroke="black" stroke-width="2"/></svg>';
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
  if (!/^(terminal.*|run-(going|waiting|finished|failed|refused)|runs-silent)$/.test(state)) return [];
  const first = state === "run-waiting" ? RUNS.waiting : state === "run-refused" ? RUNS.refused : RUNS.going;
  return [first, RUNS.finished, RUNS.failed];
};
/** The line that is being written, by its number, in each state that helps with it. */
const WRITTEN: Readonly<Record<string, readonly [number, string]>> = {
  "script-options": [6, "#SBATCH --"],
  "script-queues": [2, "#SBATCH --partition="],
  "script-modules": [7, "module load open"],
  "script-refused": [2, "#SBATCH --partition=short"],
};
const scriptIn = (state: State): string =>
  BATCH_SCRIPT.split("\n")
    .map((line, at) => (WRITTEN[state]?.[0] === at ? WRITTEN[state][1] : line))
    .join("\n");
const queue = (name: string, maxSeconds: number, longest: string, gpus = 0) => ({ name, cores: 48, memoryGb: 384, gpus, maxSeconds, longest });
const WORDS = {
  mark: "#SBATCH",
  options: slurmWords.read(new Map()).options,
  queues: [queue("short", 1200, "00:20:00"), queue("cpu", 4 * 86_400, "4-00:00:00"), queue("gpu", 4 * 86_400, "4-00:00:00", 4)],
  accounts: ["blades"],
  cards: [{ queue: "gpu", write: "gpu:v100:1", most: 4 }],
};
class Refused extends Error {
  readonly code = "rejected";
}
/** What the terminal printed (analysis-folder-page.js). */
const PROMPT = "\u001b[36mblades@login1:~/scarf-joint$\u001b[39m ";
const SAID = `${PROMPT}ls\r\ncase  logs  scripts  README.md\r\n${PROMPT}tail -n 2 logs/scarf-mesh-11482907.out\r\nlevel 1: 12 400 elements\r\nlevel 2: 48 900 elements\r\n${PROMPT}`;
const never = () => new Promise<never>(() => undefined);

/** What is behind these answers is tested in the server, against a stand-in cluster (far-folders.test.ts). */
export async function answerFolders(page: Page, state: State): Promise<void> {
  let writes = 0;
  await holdEvents(page);
  await answerWith(page, async (method, params) => {
    const silent = () => {
      throw new Refused(`${NAME} does not answer.`);
    };
    switch (method) {
      case "folders.list":
        return {
          folders: [...(inColab(state) ? [OF_COLAB] : []), { ...FOLDER, modules: MODULES[state] ?? FOLDER.modules }],
          computers: state === "choose-none" ? [] : [...(withColab(state) ? [COLAB] : []), NAME, "lab-tower"],
          machines: withColab(state) ? MACHINES : [],
          ...(state === "place-stays" ? { stays: true } : {}),
        };
      case "folders.machine":
        return never();
      case "folders.send":
        if (state === "copy-there-going") return never();
        throw Object.assign(new Refused("data/coupons/c01.csv is another file there. Choose another folder."), { code: "conflict" });
      case "folders.tree":
        if (state === "colab-ended") throw Object.assign(new Refused("The machine of Google Colab ended, and its files with it."), { code: "machine_ended" });
        if (state === "silent") return silent();
        if (SEEN[state] !== undefined && !params.dir) return { entries: [dir("case"), dir("logs"), dir("scripts"), file(SEEN[state]), file("README.md")] };
        return { entries: TREE[String(params.dir ?? "")] ?? [] };
      case "folders.read": {
        const base = { path: params.path, candidates: ["text"], bytes: 400, revision: `r${writes}`, modified: "2026-12-29T10:00:00.000Z" };
        if (state === "opening") {
          await tellPage(page, "folders.reading", { id: FOLDER.id, path: "forces.csv", bytes: 19e6, of: 48e6 });
          return never();
        }
        if (state === "large" || state === "opening-large") return { ...base, bytes: 312e6, format: "binary", facts: {}, viewer: "binary", limit: { editable: false, reason: "It is large." } };
        if (state === "table") return { ...base, format: "csv", viewer: "csv", encoding: "utf-8", content: { text: FORCES }, facts: { delimiter: ",", columns: ["time_s", "thrust_kn", "torque_knm"], totalRows: 6 } };
        if (state === "picture") return { ...base, format: "image", viewer: "image", mediaType: "image/svg+xml", facts: {} };
        if (state === "no-text") return { ...base, format: "binary", facts: {} };
        const long = state === "too-long" ? { limit: { mode: "read-only", reason: "This file is only to read here." } } : {};
        return { ...base, format: "text", facts: {}, encoding: "utf-8", content: { text: scriptIn(state) }, ...long };
      }
      case "folders.view":
        return { kind: "image", bytes: 400, mediaType: "image/svg+xml", dataUrl: `data:image/svg+xml,${encodeURIComponent(WAKE)}` };
      case "folders.fetch":
        await tellPage(page, "folders.reading", { id: FOLDER.id, path: "forces.csv", bytes: 112e6, of: 312e6 });
        return never();
      case "folders.write":
        if (state === "not-saved") return silent();
        writes += 1;
        if (state === "conflict") throw Object.assign(new Refused("It changed."), { code: "conflict", data: { revision: "r1" } });
        return { revision: `r${writes}` };
      case "folders.measure":
        if (state === "copy-asking") return never();
        return params.path === "logs" ? { files: 14, bytes: 48e6 } : { files: 1, bytes: 1200 };
      case "folders.bring":
        if (state === "copy-going") return never();
        if (state === "copy-other") throw new Refused("data/scarf-joint/joint.sh is another file, or it was changed here. Choose another folder.");
        return { path: "data/scarf-joint/joint.sh" };
      case "folders.modules":
        if (state === "modules-asking") return new Promise(() => undefined);
        return { at: today(13, 20), ...(state === "modules-none" ? {} : { modules: ["gcc/9.4.0", "gcc/12.2.0", "hdf5/1.14.0", "openfoam/v2312", "openmpi/4.1.4", "openmpi/4.1.6", "python/3.11", "python/3.12"] }) };
      case "folders.terminal":
        if (state === "terminal-asking") return never();
        return { terminal: "t-1", printed: state === "terminal-ended" ? `${SAID}exit` : SAID };
      case "folders.type":
        throw Object.assign(new Refused("That terminal ended."), { code: "not_found" });
      case "folders.resize":
        return {};
      case "folders.words":
        return { at: today(13, 20), words: WORDS };
      case "folders.attempt":
        return state === "modules-bad" ? { said: 'The following module(s) are unknown: "zlib/1.2"' } : { loaded: ["openmpi/4.1.4", "openfoam/v2312"] };
      case "folders.line":
        return { line: state === "run-with" ? `LEVEL=3 sbatch --time=08:00:00 ${SCRIPT}` : LINE };
      case "folders.runs":
        // The mockup draws the question over the page with nothing run; here there is one to stop.
        return { runs: state === "stop-run" ? [RUNS.going] : ranIn(state), ...(state === "runs-silent" ? { silent: { text: "{name} does not answer.", values: { name: NAME } } } : {}) };
      case "folders.printed":
        return { printed: PRINTED[String(params.run)] ?? "", errors: "" };
      case "folders.look":
        if (state === "choose-asking") return never();
        if (state === "choose-silent") return silent();
        if (String(params.path).endsWith("/scarf")) throw Object.assign(new Refused(`There is no such folder on ${NAME}.`), { code: "not_found" });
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
  await side(page).locator(".an-place:not(.an-mods)").click();
  await page.getByRole("menu", { name: "Where the analysis is" }).getByRole(typeof row === "string" && row.endsWith("…") ? "menuitem" : "menuitemradio", { name: row }).click();
}

async function drive(page: Page, state: State): Promise<void> {
  if (state === "silent" || state === "colab-ended") return expect(side(page).getByRole("alert")).toBeVisible();
  await expect(farTree(page, "scripts")).toBeVisible();
  await farTree(page, "scripts").click();
  const seen = SEEN[state];
  if (seen !== undefined) {
    await farTree(page, seen).click();
    if (state === "table") return expect(page.getByRole("grid", { name: seen })).toBeVisible();
    if (state === "picture") return expect(page.getByRole("img", { name: seen, exact: true })).toBeVisible();
    if (state === "opening") return expect(page.getByText("19 MB of 48 MB")).toBeVisible();
    const open = page.getByRole("button", { name: "Open it here" });
    if (state === "large") return expect(open).toBeVisible();
    await open.click();
    return expect(page.getByText("112 MB of 312 MB")).toBeVisible();
  }
  if (state !== "nothing-open" && state !== "colab-place") {
    await farTree(page, "mesh_levels.slurm").click();
    await expect(state === "no-text" ? page.getByText("This kind of file is not opened here.") : page.locator(".monaco-editor").first()).toBeVisible();
  } else await expect(farTree(page, "mesh_levels.slurm")).toBeVisible();
  const fileMenu = async (row?: string) => {
    await farTree(page, "joint.sh").click({ button: "right" });
    if (row !== undefined) await page.getByRole("menuitem", { name: row }).click();
  };
  switch (state) {
    case "menu-place":
    case "place-stays":
    case "colab-place":
      return side(page).locator(".an-place:not(.an-mods)").click();
    case "modules":
    case "modules-empty":
    case "modules-find":
    case "modules-asking":
    case "modules-good":
    case "modules-bad":
    case "modules-none":
      await page.getByRole("button", { name: /^Modules/ }).click();
      if (state === "modules-asking") return expect(page.getByText(/Asking campus-cluster which it has/)).toBeVisible();
      if (state === "modules-none") return expect(page.getByRole("textbox", { name: "Lines before each run" })).toBeVisible();
      await expect(page.getByRole("list", { name: "Modules of campus-cluster" })).toBeVisible();
      if (state === "modules-find") return page.getByRole("searchbox", { name: "Find a module" }).fill("open");
      if (state !== "modules-good" && state !== "modules-bad") return;
      await page.getByRole("button", { name: "Try them" }).click();
      return expect(page.getByText(/^That (works|does not work)/)).toBeVisible();
    case "terminal":
    case "terminal-asking":
    case "terminal-ended":
    case "terminal-runs": {
      await side(page).getByRole("button", { name: "Terminal" }).click();
      if (state === "terminal-asking") return expect(page.getByText("Connecting to campus-cluster…")).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Terminal in scarf-joint" })).toBeFocused();
      if (state === "terminal-ended") {
        await page.keyboard.press("Enter");
        return expect(page.getByText("The terminal ended.")).toBeVisible();
      }
      if (state === "terminal-runs") return page.getByRole("tab", { name: "Runs" }).click();
      return;
    }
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
    case "new-batch":
      await farTree(page, "joint.sh").focus();
      await page.getByRole("button", { name: "New", exact: true }).click();
      await page.getByRole("menuitem", { name: "New batch script…" }).click();
      return expect(page.getByRole("textbox", { name: "New batch script in scripts/" })).toBeVisible();
    case "script-options":
    case "script-queues":
    case "script-modules": {
      const [line] = WRITTEN[state] ?? [0];
      await page.locator(".monaco-editor .view-line").nth(line).click();
      await page.keyboard.press("End");
      await page.keyboard.press("Control+Space");
      return expect(page.locator(".suggest-widget .monaco-list-row").first()).toBeVisible();
    }
    case "script-refused":
      await expect(page.locator(".squiggly-error")).toBeVisible();
      // A pointer that was there before the editor was ready says nothing: it comes again.
      return expect(async () => {
        await page.mouse.move(700, 700);
        await page.locator(".squiggly-error").hover({ force: true });
        await expect(page.getByRole("tooltip")).toBeVisible({ timeout: 1500 });
      }).toPass();
    case "rename":
      return fileMenu("Rename…");
    case "copy":
    case "copy-folder":
    case "copy-asking":
    case "copy-going":
    case "copy-other":
    case "copied": {
      const name = state === "copy" || state === "copy-other" || state === "copied" ? "joint.sh" : "logs";
      await farTree(page, name).click({ button: "right" });
      await page.getByRole("menuitem", { name: "Copy to the project…" }).click();
      const asked = page.getByRole("dialog", { name: `Copy ${name} to the project` });
      await expect(asked.getByText(state === "copy-asking" ? "Counting its files…" : name === "logs" ? "14 files, 48" : "1.2 kB")).toBeVisible();
      if (state === "copy" || state === "copy-folder" || state === "copy-asking") return;
      await asked.getByRole("button", { name: "Copy" }).click();
      if (state === "copied") return expect(page.getByRole("status").getByText("Copied to")).toBeVisible();
      return expect(asked.getByRole(state === "copy-going" ? "status" : "alert")).toBeVisible();
    }
    case "copy-there":
    case "copy-there-going":
    case "copy-there-other": {
      await side(page).getByRole("button", { name: "New", exact: true }).click();
      await page.getByRole("menuitem", { name: "Copy from the project…" }).click();
      const asked = page.getByRole("dialog", { name: "Copy from the project" });
      await asked.getByRole("combobox", { name: "File or folder of the project" }).fill("data/coupons");
      await asked.getByRole("textbox", { name: "Folder of scarf-joint" }).fill("data");
      if (state === "copy-there") return;
      await asked.getByRole("button", { name: "Copy" }).click();
      return expect(asked.getByRole(state === "copy-there-going" ? "status" : "alert")).toBeVisible();
    }
    case "give-back":
      return place(page, "Give the machine back…");
    case "choose-colab":
    case "choose-colab-asking": {
      await place(page, "A folder of another computer…");
      const asked = page.getByRole("dialog", { name: "Work in a folder of another computer" });
      await asked.getByRole("combobox", { name: "Computer" }).selectOption(COLAB);
      await expect(asked.getByRole("combobox", { name: "Machine" })).toBeVisible();
      if (state === "choose-colab") return;
      await asked.getByRole("button", { name: "Get the machine" }).click();
      return expect(asked.getByRole("status")).toBeVisible();
    }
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
    await page.evaluate((id) => localStorage.setItem("kinquiria.analysis.place", id), inColab(state) ? OF_COLAB.id : FOLDER.id);
    // It was read before the answers above were in their place.
    await page.reload();
    await drive(page, state);
  },
}));
