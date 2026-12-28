import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { answerWith } from "./answer.ts";
import type { LibraryApp } from "./library-app.ts";
import type { PlaceScreen } from "./place-parity.ts";

const HOUR = 3600;
const DAY = 24 * HOUR;
const NAME = "campus-cluster";
const FOLDER = "/scratch/blades/kinquiria";
/** An hour of today: the page says the day of any other. */
const today = (hour: number, minute: number): string => {
  const at = new Date();
  at.setHours(hour, minute, 0, 0);
  return at.toISOString();
};
const job = (id: string, name: string, path: string, more: object) => ({
  id, computer: NAME, path, name, at: today(12, 8), queue: "cpu", maxSeconds: 4 * HOUR, cores: 8, memoryGb: 16, gpus: 0, before: "module load python/3.12",
  sent: [{ path, bytes: 4000 }, { path: "data/coupons.csv", bytes: 44_000 }], files: [], brought: [], ...more,
});
const MADE = [{ path: "results/mesh_l1.vtu", bytes: 600_000 }, { path: "results/mesh_l2.vtu", bytes: 1_700_000 }, { path: "results/summary.csv", bytes: 9000 }];
const JOBS = {
  sweep: job("J-00000011", "Fatigue sweep, B1 to B3", "sweep.py", { state: "running", number: "11482907", seconds: 72 * 60, node: "n6085" }),
  boot: job("J-00000012", "Bootstrap of the interval", "bootstrap.py", { state: "waiting", at: today(12, 55), number: "11482951", seconds: 25 * 60, reason: "Priority", cores: 4, memoryGb: 8, maxSeconds: 2 * HOUR }),
  mesh: job("J-00000013", "Mesh of the scarf joint", "scarf_mesh.py", { state: "finished", number: "11479210", seconds: 8040, waited: 1080, peakRssKb: 3_027_343, node: "n6102", python: "3.12.4", files: MADE }),
  cohesive: job("J-00000014", "Cohesive fit", "cohesive.py", { state: "failed", why: "memory", number: "11481377", seconds: 41, queue: "short", cores: 1, memoryGb: 2, maxSeconds: 1200 }),
};
const PRINTED: Record<string, string> = { "J-00000011": "B1: 46 coupons\nB2: 44 coupons\n", "J-00000013": "level 1: 12 400 elements\nlevel 2: 48 900 elements\n", "J-00000014": "Traceback (most recent call last):\nMemoryError\n" };
const queue = (name: string, maxSeconds: number, freeNodes: number, gpus: number, running: number, mostRunning: number, inAll: number, mostInAll: number) => ({ name, maxSeconds, freeNodes, gpus, running, mostRunning, inAll, mostInAll, cores: 48, memoryGb: 384 });
const QUEUES = [queue("short", 1200, 9, 0, 0, 1, 0, 1), queue("cpu", 4 * DAY, 12, 0, 1, 4, 2, 24), queue("long", 31 * DAY, 12, 0, 1, 3, 2, 18), queue("gpu", 4 * DAY, 5, 4, 0, 4, 0, 24)];
const OTHERS = [
  { name: "wake_fine_03", number: "11400001", state: "running", queue: "long", seconds: 3 * DAY + 4 * HOUR, maxSeconds: 10 * DAY },
  { name: "wake_fine_04", number: "11400002", state: "waiting", queue: "long", seconds: 2 * DAY },
];
const COMPUTER = { name: NAME, folder: FOLDER, before: "module load python/3.12", version: "23.11", bytes: 61_000_000 };

/** The states of computers.html, and the parts of a script that are of another computer (`script`). */
const STATES = [
  "rest", "waiting", "finished", "failed", "no-answer", "brought", "queues", "details", "menu-computer", "no-jobs", "none",
  "new", "new-asking", "new-found", "new-refused", "edit", "stop", "bring", "remove",
] as const;
type State = (typeof STATES)[number];

/** What is behind these answers is tested in the server, against a stand-in cluster (computers.test.ts). */
export async function answerComputers(page: Page, state: State | "script"): Promise<void> {
  const silent = state === "no-answer";
  const jobs = state === "no-jobs" ? [] : Object.values(JOBS).map((one) => (state === "brought" && one === JOBS.mesh ? { ...one, brought: MADE.slice(0, 2).map(({ path }) => path) } : one));
  const computer = { ...COMPUTER, answered: silent ? today(13, 2) : new Date().toISOString(), ...(silent ? { silent: { since: today(13, 2), said: "Connection timed out" } } : {}) };
  const of = (id: unknown) => jobs.find((one) => one.id === id) ?? JOBS.sweep;
  await answerWith(page, (method, params) => {
    switch (method) {
      case "computers.list": return { computers: state === "none" ? [] : [{ computer, running: jobs.length === 0 ? 0 : 1, waiting: jobs.length === 0 ? 0 : 1 }] };
      case "computers.read": return { computer, asking: false, jobs, others: OTHERS, queues: QUEUES };
      case "computers.job": return { job: of(params.id), printed: PRINTED[String(params.id)] ?? "" };
      case "computers.jobs": return { jobs: state === "script" ? [{ ...JOBS.sweep, name: "Fatigue sweep, all batches", path: params.path }] : [] };
      case "computers.inputs": return { files: [{ path: params.path, bytes: 4000 }, { path: "data/coupons.csv", bytes: 44_000 }] };
      case "computers.files": return { files: MADE.map((file, at) => ({ ...file, here: at === 2 ? "changed" : "none" })) };
      case "computers.look": return { version: "23.11", folder: FOLDER, queues: 4 };
      default: return undefined;
    }
  });
}

const main = (page: Page) => page.getByRole("main");
const dockOf = (page: Page) => page.getByRole("complementary", { name: "Dock" });
const press = (page: Page, name: string) => dockOf(page).getByRole("button", { name }).click();

async function drive(page: Page, state: State): Promise<void> {
  const chosen = { waiting: "Bootstrap of the interval", finished: "Mesh of the scarf joint", bring: "Mesh of the scarf joint", brought: "Mesh of the scarf joint", failed: "Cohesive fit" }[state as string];
  if (state === "none") {
    await expect(main(page).getByRole("heading", { name: "Run on another computer" })).toBeVisible();
    return;
  }
  await expect(main(page).getByRole("heading", { name: NAME, exact: true })).toBeVisible();
  if (chosen !== undefined) {
    await main(page).getByRole("button", { name: chosen }).click();
    await expect(dockOf(page).getByRole("article", { name: chosen })).toBeVisible();
  }
  if (state === "queues") await page.getByRole("tab", { name: "Queues" }).click();
  if (state === "details") await page.getByRole("tab", { name: "Details" }).click();
  if (state === "menu-computer") await main(page).getByRole("button", { name: "More actions" }).click();
  if (state === "stop") await press(page, "Stop the job…");
  if (state === "bring") {
    await press(page, "Bring its files…");
    await expect(page.getByRole("button", { name: "Bring 2 files" })).toBeVisible();
  }
  if (state === "edit" || state === "remove") {
    await main(page).getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: state === "edit" ? "Change…" : "Take it out…" }).click();
  }
  if (!state.startsWith("new")) return;
  await page.getByRole("button", { name: "Add a computer" }).click();
  await page.getByRole("textbox", { name: "What you write after ssh" }).fill(NAME);
  if (state === "new") return;
  if (state === "new-asking") await page.route("**/rpc", (route) => ((route.request().postDataJSON() as { method: string }).method === "computers.look" ? undefined : route.fallback()));
  if (state === "new-refused")
    await page.route("**/rpc", async (route) => {
      const call = route.request().postDataJSON() as { id: string; method: string };
      if (call.method !== "computers.look") return route.fallback();
      await route.fulfill({ json: { id: call.id, ok: false, error: { code: "rejected", message: "ssh says: Permission denied (publickey)." } } });
    });
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(state === "new-asking" ? page.getByText(`Asking ${NAME} what it has…`) : state === "new-refused" ? page.getByRole("alert") : page.getByRole("button", { name: "Add it" })).toBeVisible();
}

export const COMPUTER_SCREENS: readonly PlaceScreen[] = STATES.map((state) => ({
  screen: state === "rest" ? "computers" : `computers ${state}`,
  page: "computers",
  mockup: "computers.html",
  mockupHash: state === "rest" ? "" : `#${state}`,
  route: "#/computers",
  async seed(app: LibraryApp) {
    for (const name of ["sweep.py", "bootstrap.py", "scarf_mesh.py", "cohesive.py"]) await writeFile(join(app.fixture.projectDir, name), "print(1)\n");
  },
  async open(page: Page) {
    await answerComputers(page, state);
    // It was read before the answers above were in their place.
    await page.reload();
    await drive(page, state);
  },
}));
