import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { refusal } from "../../../packages/workbench-server/dist/errors.js";
import { remoteServices } from "../../../packages/workbench-server/dist/services/registry.js";
import { answerWith } from "./answer.ts";
import type { LibraryApp } from "./library-app.ts";
import type { PlaceScreen } from "./place-parity.ts";

const HOUR = 3600;
const DAY = 24 * HOUR;
const NAME = "campus-cluster";
/** What each service says of itself is what the application has: only what its computers answer is of this file. */
const SERVICES = remoteServices({ ssh: { env: {}, home: "/home/blades" }, colab: { env: {}, configDir: "/tmp", keepDir: "/tmp" } });
const of = (kind: string) => {
  const found = SERVICES.of(kind);
  if (found === undefined) throw new Error(`no service ${kind}`);
  return { kind, traits: found.backend.traits };
};
const [SLURM, PLAIN, GOOGLE] = [of("slurm"), of("ssh"), of("colab")];
const COLAB_SERVICE = SERVICES.of("colab")?.service;
const SSH_SERVICE = SERVICES.of("slurm")?.service;
const FOLDER = "/scratch/blades/kinquiria";
/** An hour of today: the page says the day of any other. */
const today = (hour: number, minute: number): string => {
  const at = new Date();
  at.setHours(hour, minute, 0, 0);
  return at.toISOString();
};
const job = (id: string, name: string, path: string, more: object) => ({
  id, computer: NAME, ...SLURM, path, name, at: today(12, 8), queue: "cpu", maxSeconds: 4 * HOUR, cores: 8, memoryGb: 16, gpus: 0, before: "module load python/3.12",
  sent: [{ path, bytes: 4000 }, { path: "data/coupons.csv", bytes: 44_000 }], files: [], brought: [], ...more,
});
const MADE = [{ path: "results/mesh_l1.vtu", bytes: 600_000 }, { path: "results/mesh_l2.vtu", bytes: 1_700_000 }, { path: "results/summary.csv", bytes: 9000 }];
/** The environment of the project that some jobs were sent with. */
const SENT_WITH = { name: "fatigue-fe", lock: "1afcf942" };
const JOBS = {
  sweep: job("J-00000011", "Fatigue sweep, B1 to B3", "sweep.py", { state: "running", environment: SENT_WITH, number: "11482907", seconds: 72 * 60, node: "n6085" }),
  boot: job("J-00000012", "Bootstrap of the interval", "bootstrap.py", { state: "waiting", at: today(12, 55), number: "11482951", seconds: 25 * 60, reason: "Priority", cores: 4, memoryGb: 8, maxSeconds: 2 * HOUR }),
  mesh: job("J-00000013", "Mesh of the scarf joint", "scarf_mesh.py", { state: "finished", number: "11479210", seconds: 8040, waited: 1080, peakRssKb: 3_027_343, node: "n6102", python: "3.12.4", files: MADE }),
  cohesive: job("J-00000014", "Cohesive fit", "cohesive.py", { state: "failed", why: "memory", number: "11481377", seconds: 41, queue: "short", cores: 1, memoryGb: 2, maxSeconds: 1200 }),
};
const PRINTED: Record<string, string> = { "J-00000011": "B1: 46 coupons\nB2: 44 coupons\n", "J-00000013": "level 1: 12 400 elements\nlevel 2: 48 900 elements\n", "J-00000014": "Traceback (most recent call last):\nMemoryError\n", "J-00000021": "epoch 1: 0.412\nepoch 2: 0.305\n", "J-00000022": "epoch 9: 0.118\n" };
const queue = (name: string, maxSeconds: number, freeNodes: number, gpus: number, running: number, mostRunning: number, inAll: number, mostInAll: number) => ({ name, maxSeconds, freeNodes, gpus, running, mostRunning, inAll, mostInAll, cores: 48, memoryGb: 384 });
const QUEUES = [queue("short", 1200, 9, 0, 0, 1, 0, 1), queue("cpu", 4 * DAY, 12, 0, 1, 4, 2, 24), queue("long", 31 * DAY, 12, 0, 1, 3, 2, 18), queue("gpu", 4 * DAY, 5, 4, 0, 4, 0, 24)];
const OTHERS = [
  { name: "wake_fine_03", id: "11400001", state: "running", queue: "long", seconds: 3 * DAY + 4 * HOUR, maxSeconds: 10 * DAY, node: "n6085" },
  { name: "wake_fine_04", id: "11400002", state: "waiting", queue: "long", seconds: 2 * DAY, maxSeconds: 10 * DAY, reason: "Priority" },
];
const yesterday = (): string => {
  const at = new Date(today(18, 20));
  at.setDate(at.getDate() - 1);
  return at.toISOString();
};
const PAST = [
  { name: "wake_coarse_02", id: "11390002", state: "finished", queue: "long", seconds: 26 * HOUR, at: today(11, 40) },
  { name: "wake_coarse_01", id: "11390001", state: "failed", why: "script", exitCode: 1, queue: "long", seconds: 41, at: yesterday() },
];
/** What the queue says of one of them when it is chosen. */
const seenOf = (id: string) => ({
  folder: "/scratch/blades/wake", script: "/scratch/blades/wake/fine.slurm", line: `sbatch fine.slurm ${id.slice(-1)}`, cores: 48, nodes: 1, memory: "384G",
  ...({ "11400001": { node: "n6085" }, "11390002": { node: "n6102" }, "11390001": { node: "n6102" } } as Record<string, object>)[id],
  printed: ({ "11400001": "Time = 118.2\nTime = 118.4\n", "11390002": "Time = 240\nEnd\n", "11390001": "cannot open file constant/mesh\n" } as Record<string, string>)[id] ?? "", errors: "",
});
const COMPUTER = { ...SLURM, service: "ssh", settings: { host: NAME }, line: `ssh ${NAME}`, name: NAME, folder: FOLDER, before: "module load python/3.12", version: "23.11", bytes: 961_000_000, environmentBytes: 900_000_000, space: { free: 312e9, total: 1e12, own: true } };

/** Google Colab: a machine for each job, and what each one has. */
const COLAB = "Google Colab";
const onColab = (id: string, name: string, more: object) => ({ ...job(id, name, "train.py", more), computer: COLAB, ...GOOGLE, queue: "T4", cores: 2, memoryGb: 12, gpus: 1, before: "" });
const MODEL = [{ path: "results/loss.csv", bytes: 9000 }, { path: "results/model.npz", bytes: 1_700_000 }];
const COLAB_JOBS = [
  onColab("J-00000021", "Training of the surrogate", { state: "running", number: "kq-J-00000021", seconds: 72 * 60 }),
  onColab("J-00000022", "First training", { state: "finished", number: "kq-J-00000022", seconds: 8040, peakRssKb: 3_027_343, python: "3.13.18", files: MODEL }),
  { ...onColab("J-00000023", "Training, all batches", { state: "unsent", why: "refused", said: "Backend rejected accelerator 'A100'." }), queue: "A100", cores: 0, memoryGb: 0 },
];
const machine = (name: string, cores: number, memoryGb: number, gpus: number) => ({ name, cores, memoryGb, gpus, freeNodes: 0, maxSeconds: 12 * HOUR });
const MACHINES = [machine("CPU", 2, 12, 0), machine("T4", 2, 12, 1), machine("L4", 0, 0, 1), machine("A100", 0, 0, 1)];
const COLAB_COMPUTER = { ...GOOGLE, service: "colab", settings: {}, name: COLAB, folder: "/content/kq", before: "", version: "0.8.1" };

/** A computer with no queue: the cores it has, and what is in use. */
const TOWER = "lab-tower";
const onTower = (one: ReturnType<typeof job>, name: string, more: object) => ({ ...one, name, environment: undefined, computer: TOWER, ...PLAIN, queue: "no-queue", memoryGb: 251, gpus: 2, before: "", node: undefined, waited: undefined, ...more });
const TOWER_JOBS = [
  onTower(JOBS.sweep, "Fit of all batches", { number: "48213", cores: 16 }),
  onTower(JOBS.mesh, "Mesh of the scarf joint", { number: "40127" }),
  onTower(JOBS.cohesive, "Cohesive fit", { number: "39004", why: "node" }),
];
const TOWER_COMPUTER = { ...PLAIN, service: "ssh", settings: { host: TOWER }, line: `ssh ${TOWER}`, name: TOWER, folder: "/home/blades/kinquiria", before: "", version: "Ubuntu 24.04.1 LTS", bytes: 61_000_000, space: { free: 640e9, total: 2e12, own: false } };
const TOWER_HAS = [{ name: "no-queue", cores: 64, busyCores: 19, memoryGb: 251, freeMemoryGb: 180, gpus: 2, freeNodes: 0 }];

/** The states of computers.html, and the parts of a script that are of another computer (`script`). */
const STATES = [
  "rest", "waiting", "finished", "failed", "no-answer", "brought", "queues", "details", "menu-computer", "no-jobs", "none", "stays",
  "new", "new-asking", "new-found", "new-refused", "edit", "stop", "bring", "forget", "remove", "packing", "going", "unpacked", "drop",
  "other", "other-waiting", "other-held", "past", "past-failed", "stop-other", "change-job", "change-long", "again-job",
  "ssh", "ssh-finished", "ssh-failed", "ssh-computer", "ssh-details", "new-ssh-found", "ssh-edit",
  "colab", "colab-finished", "colab-refused", "colab-machines", "colab-details",
  "new-colab", "new-colab-found", "new-colab-missing", "new-colab-uv", "new-colab-out", "new-colab-code", "new-colab-wrong", "colab-signed-out", "stop-colab", "bring-colab", "forget-colab",
] as const;
type State = (typeof STATES)[number];

/** A job whose environment is being packed, and one whose environment could not be. */
const ON_ITS_WAY = { packing: { state: "sending", step: "packing" }, going: { state: "sending", step: "environment", progress: { sent: 43_000_000, of: 180_000_000 } }, unpacked: { state: "unsent", why: "environment", said: "no wheel of mypackage" } };

/** What is behind these answers is tested in the server, against a stand-in cluster (computers.test.ts). */
export async function answerComputers(page: Page, state: State | "script"): Promise<void> {
  const signedOut = state === "colab-signed-out";
  const silent = state === "no-answer" || signedOut;
  const google = /^colab|^(stop|bring|forget)-colab$/.test(state);
  const tower = state.startsWith("ssh");
  const jobs = google ? COLAB_JOBS : tower ? TOWER_JOBS : state === "no-jobs" ? [] : Object.values(JOBS).map((one) => (one === JOBS.boot && /^(packing|going|unpacked)$/.test(state) ? { ...one, ...ON_ITS_WAY[state as "packing"], number: undefined, seconds: undefined, environment: SENT_WITH } : /^(brought|forget)$/.test(state) && one === JOBS.mesh ? { ...one, brought: MADE.slice(0, 2).map(({ path }) => path) } : one));
  const computer = { ...(google ? COLAB_COMPUTER : tower ? TOWER_COMPUTER : COMPUTER), answered: silent ? today(13, 2) : new Date().toISOString(), ...(silent ? { silent: { since: today(13, 2), said: signedOut ? "nobody is signed in" : "Connection timed out", ...(signedOut ? { signIn: true } : {}) } } : {}) };
  const of = (id: unknown) => jobs.find((one) => one.id === id) ?? JOBS.sweep;
  const made = google ? MODEL : MADE;
  await answerWith(page, (method, params) => {
    switch (method) {
      case "computers.list": return { services: SERVICES.all.map(({ offer }) => offer), stays: state === "stays", computers: state === "none" ? [] : [{ computer, running: jobs.length === 0 ? 0 : 1, waiting: google || tower || jobs.length === 0 ? 0 : 1 }] };
      case "computers.read": return { computer, asking: false, jobs, others: google || tower ? [] : OTHERS.map((one) => (state === "other-held" && one.state === "waiting" ? { ...one, reason: "JobHeldUser" } : one)), past: google || tower ? [] : PAST, manages: !google && !tower, queues: google ? MACHINES : tower ? TOWER_HAS : QUEUES };
      case "computers.queued": return seenOf(String(params.id));
      case "computers.job": return { job: of(params.id), printed: PRINTED[String(params.id)] ?? "" };
      case "computers.jobs": return { jobs: state === "script" ? [{ ...JOBS.sweep, name: "Fatigue sweep, all batches", path: params.path }] : [] };
      case "computers.inputs": return { files: [{ path: params.path, bytes: 4000 }, { path: "data/coupons.csv", bytes: 44_000 }], environment: { name: "fatigue-fe", lock: "5e02b7d1", bytes: 180_000_000 } };
      case "computers.files": return { files: made.map((file, at) => ({ ...file, here: at === 2 ? "changed" : "none" })) };
      case "computers.look": if (params.name === COLAB) return { needs: COLAB_SERVICE?.met?.("0.8.1") ?? [], found: { traits: GOOGLE.traits, version: "0.8.1", folder: "/content/kq", queues: 4 } };
        if (params.name === TOWER) return { needs: [], found: { traits: PLAIN.traits, version: TOWER_COMPUTER.version, folder: TOWER_COMPUTER.folder, queues: 1, cores: 64, memoryGb: 251 } };
        return { needs: [], found: { traits: SLURM.traits, version: "23.11", folder: FOLDER, queues: 4 } };
      case "computers.signIn": return { url: "about:blank#google" };
      case "computers.signInCancel": return {};
      case "computers.written": return { settings: params.settings };
      default: return undefined;
    }
  });
}

const main = (page: Page) => page.getByRole("main");
const dockOf = (page: Page) => page.getByRole("complementary", { name: "Dock" });
const press = (page: Page, name: string) => dockOf(page).getByRole("button", { name }).click();

async function driveColab(page: Page, state: State): Promise<void> {
  await expect(main(page).getByRole("heading", { name: COLAB, exact: true })).toBeVisible();
  const chosen = { "colab-finished": "First training", "bring-colab": "First training", "forget-colab": "First training", "colab-refused": "Training, all batches" }[state as string] ?? "Training of the surrogate";
  await main(page).getByRole("button", { name: chosen }).click();
  await expect(dockOf(page).getByRole("article", { name: chosen })).toBeVisible();
  if (state === "colab-machines") await page.getByRole("tab", { name: "Machines" }).click();
  if (state === "colab-details") await page.getByRole("tab", { name: "Details" }).click();
  if (state === "stop-colab") await press(page, "Stop the job…");
  if (state === "forget-colab") await press(page, "Take out of the list…");
  if (state === "bring-colab") {
    await press(page, "Bring its files…");
    await expect(page.getByRole("button", { name: "Bring 2 files" })).toBeVisible();
  }
}

const WRONG_CODE = "Google did not take that code. Each code is good once: open the page again and copy the new one.";
/** Every answer of this method is this. */
async function answered(page: Page, method: string, answer: object): Promise<void> {
  await page.route("**/rpc", (route) => {
    const call = route.request().postDataJSON() as { id: string; method: string };
    if (call.method !== method) return route.fallback();
    return route.fulfill({ json: { id: call.id, ...answer } });
  });
}
const looked = (page: Page, answer: object) => answered(page, "computers.look", answer);
/** What Colab still needs here, as its service says it of a refusal. */
const needs = (page: Page, code: string) => looked(page, { ok: true, result: { needs: COLAB_SERVICE?.missing?.(refusal(code, "x")) ?? [] } });

async function driveTower(page: Page, state: State): Promise<void> {
  await expect(main(page).getByRole("heading", { name: TOWER, exact: true })).toBeVisible();
  const chosen = { "ssh-finished": "Mesh of the scarf joint", "ssh-failed": "Cohesive fit" }[state as string] ?? "Fit of all batches";
  await main(page).getByRole("button", { name: chosen }).click();
  await expect(dockOf(page).getByRole("article", { name: chosen })).toBeVisible();
  if (state === "ssh-computer") await page.getByRole("tab", { name: "Computer" }).click();
  if (state === "ssh-details") await page.getByRole("tab", { name: "Details" }).click();
  if (state !== "ssh-edit") return;
  await main(page).getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Change…" }).click();
}

async function drive(page: Page, state: State): Promise<void> {
  if (state.startsWith("ssh")) return driveTower(page, state);
  if (/^colab|^(stop|bring|forget)-colab$/.test(state)) return driveColab(page, state);
  const chosen = { packing: "Bootstrap of the interval", going: "Bootstrap of the interval", unpacked: "Bootstrap of the interval", waiting: "Bootstrap of the interval", finished: "Mesh of the scarf joint", bring: "Mesh of the scarf joint", forget: "Mesh of the scarf joint", brought: "Mesh of the scarf joint", failed: "Cohesive fit", other: "wake_fine_03", "stop-other": "wake_fine_03", "other-waiting": "wake_fine_04", "other-held": "wake_fine_04", "change-job": "wake_fine_04", "change-long": "wake_fine_04", past: "wake_coarse_02", "again-job": "wake_coarse_02", "past-failed": "wake_coarse_01" }[state as string];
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
  if (state === "details" || state === "drop") await page.getByRole("tab", { name: "Details" }).click();
  if (state === "drop") await main(page).getByRole("button", { name: "Delete them…" }).click();
  if (state === "menu-computer") await main(page).getByRole("button", { name: "More actions" }).click();
  if (state === "past" || state === "past-failed" || state === "other") await expect(dockOf(page).locator(".out-text")).toBeVisible();
  if (state === "change-job" || state === "change-long") await press(page, "Change…");
  if (state === "change-job" || state === "change-long") await page.getByRole("combobox", { name: "Queue" }).selectOption("cpu");
  if (state === "change-job") await page.getByRole("textbox", { name: "Longest time" }).fill("2");
  if (state === "again-job") await press(page, "Send it again…");
  if (state === "stop" || state === "stop-other") await press(page, "Stop the job…");
  if (state === "forget") await press(page, "Take out of the list…");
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
  if (state.startsWith("new-colab")) {
    if (state === "new-colab-missing") await needs(page, "colab_missing");
    if (state === "new-colab-uv") await needs(page, "uv_missing");
    if (state === "new-colab") await page.route("**/rpc", (route) => ((route.request().postDataJSON() as { method: string }).method === "computers.look" ? undefined : route.fallback()));
    const out = /^new-colab-(out|code|wrong)$/.test(state);
    if (out) await needs(page, "colab_signed_out");
    if (state === "new-colab-wrong") await answered(page, "computers.signInCode", { ok: false, error: { code: "rejected", message: WRONG_CODE } });
    // It looks as soon as it is chosen.
    await page.getByRole("combobox", { name: "What it is" }).selectOption(COLAB);
    await expect(state === "new-colab-found" ? page.getByRole("button", { name: "Add it" }) : page.getByText({ "new-colab": "Looking…", "new-colab-uv": "neither is on this computer" }[state as string] ?? (out ? "A page of Google opens in your browser" : "It is not on this computer."))).toBeVisible();
    if (!out || state === "new-colab-out") return;
    await page.getByRole("button", { name: "Continue in the browser" }).click();
    if (state === "new-colab-code") return expect(page.getByRole("textbox", { name: "The code of the page" })).toBeFocused();
    await page.getByRole("textbox", { name: "The code of the page" }).fill("4/old");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    return;
  }
  await page.getByRole("textbox", { name: "Server" }).fill(state === "new-ssh-found" ? TOWER : NAME);
  if (state === "new") return;
  if (state === "new-asking") await page.route("**/rpc", (route) => ((route.request().postDataJSON() as { method: string }).method === "computers.look" ? undefined : route.fallback()));
  if (state === "new-refused") {
    const { code, message, said } = SSH_SERVICE?.explain?.(refusal("rejected", "ssh says: {said}", { said: "Permission denied (publickey)." }), { host: NAME }) as ReturnType<typeof refusal>;
    await looked(page, { ok: false, error: { code, message, said } });
  }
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
    for (const name of ["sweep.py", "bootstrap.py", "scarf_mesh.py", "cohesive.py", "train.py"]) await writeFile(join(app.fixture.projectDir, name), "print(1)\n");
  },
  async open(page: Page) {
    await answerComputers(page, state);
    // It was read before the answers above were in their place.
    await page.reload();
    await drive(page, state);
  },
}));
