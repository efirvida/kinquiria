import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { dock, menu, openScript, seedAnalysis } from "./analysis-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { SCRIPT_PATH } from "./notebook-parity.ts";

/**
 * What a person does with another computer (ADR-0087; computers.html), against a stand-in cluster whose `ssh` and queue are real programs
 * and whose jobs really run (install-fake-cluster.mjs). It has two jobs of the person that were not sent from here.
 */
test.use({ environments: true, clock: "real" });
test.skip(process.platform !== "linux", "the stand-in cluster is of Linux");

const NAME = "campus-cluster";
const main = (page: Page) => page.getByRole("main");
const window = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name }).or(page.getByRole("alertdialog", { name }));
const add = (app: LibraryApp) => app.call("computers.add", { service: "ssh", name: NAME, folder: join(app.cluster, "scratch", "kq"), before: "" });
const cancelled = (app: LibraryApp) => (existsSync(join(app.cluster, "cancelled")) ? readFileSync(join(app.cluster, "cancelled"), "utf8").trim() : "");
const script = (app: LibraryApp, text: string) => writeFileSync(join(app.fixture.projectDir, SCRIPT_PATH), text);

async function openSweep(page: Page, app: LibraryApp, text: string): Promise<void> {
  await seedAnalysis(app, "script");
  await add(app);
  script(app, text);
  await openApp(page, app, "#/notebook");
  await openScript(page);
}
/** Opens the window of a job and chooses the cluster. */
async function askFar(page: Page): Promise<void> {
  await menu(page, "Ways to run", "Run as a job…");
  await page.getByRole("combobox", { name: "Where it runs" }).selectOption(NAME);
  await expect(page.getByRole("combobox", { name: "Queue" })).toHaveValue("cpu");
}
/** Asks the cluster now, as the person does, until the page says it. */
async function askUntil(page: Page, seen: () => Promise<void>): Promise<void> {
  await expect(async () => {
    await main(page).getByRole("button", { name: "Ask now" }).click();
    await seen();
  }).toPass({ timeout: 15_000, intervals: [300] });
}

test("a computer is found from where the code runs, refused in the words of ssh, and added", async ({ page, app }) => {
  await seedAnalysis(app, "script");
  await openApp(page, app, "#/notebook");
  await openScript(page);
  await menu(page, "Where this runs", "Other computers…");
  await expect(page.getByRole("heading", { name: "Run on another computer" })).toBeVisible();
  await main(page).getByRole("button", { name: "Add a computer" }).click();
  const host = page.getByRole("textbox", { name: "Server" });
  await expect(host).toBeFocused();
  await host.fill("nokey");
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(window(page, "Add a computer").getByRole("alert")).toContainText(/publickey.*It needs a key/);
  await expect(host).toBeFocused();
  // What a person copies from a terminal is taken as it is.
  await host.fill(`ssh -p 2222 me@${NAME}`);
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(host).toHaveValue(NAME);
  await expect(page.getByRole("textbox", { name: "Port" })).toHaveValue("2222");
  await expect(page.getByRole("textbox", { name: "User" })).toHaveValue("me");
  await expect(page.getByText("It has Slurm 23.11.1, and your account can use 4 queues.")).toBeVisible();
  const folder = page.getByRole("textbox", { name: "Folder for the work there" });
  await expect(folder).toBeFocused();
  await expect(folder).toHaveValue(/scratch\/kinquiria$/);
  await page.getByRole("button", { name: "Add it" }).click();
  await expect(main(page).getByRole("heading", { name: NAME })).toBeVisible();
  const others = main(page).getByRole("table", { name: "Others of your account" });
  await expect(others.getByRole("row", { name: /wake_fine_03 running long/ })).toBeVisible();
  await page.getByRole("tab", { name: "Queues" }).click();
  await expect(page.getByRole("row", { name: /^long 31 days \d+ 1 of 3 2 of 18/ })).toBeVisible();
  expect(cancelled(app)).toBe("");
});

test("a script is sent with what it needs, and what it made is brought when the person says so", async ({ page, app }) => {
  await openSweep(page, app, 'import os\nrows = open("data/extra.txt").read()\nos.makedirs("results", exist_ok=True)\nopen("results/out.txt", "w").write(rows * 2)\nprint("rows read")\n');
  writeFileSync(join(app.fixture.projectDir, "data", "extra.txt"), "one\n");
  writeFileSync(join(app.cluster, "hold"), "");
  await askFar(page);
  await page.getByText("What is sent").click();
  await page.getByRole("button", { name: "Add a file…" }).click();
  await page.getByRole("dialog", { name: "Send another file" }).getByRole("searchbox").fill("extra");
  await expect(page.getByRole("radio", { name: /extra\.txt/ })).toBeChecked();
  // Enter chooses the file, and does not send the job.
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Send another file" })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Files that are sent" })).toContainText("data/extra.txt");
  await page.getByRole("spinbutton", { name: "Cores" }).or(page.getByRole("textbox", { name: "Cores" })).fill("2");
  await page.getByRole("button", { name: "Send the job" }).click();
  const card = dock(page).getByRole("article", { name: "fit_sn" });
  await expect(card).toContainText(`On ${NAME}.`);
  await card.getByRole("link", { name: NAME }).click();
  const sent = main(page).getByRole("table", { name: "Sent from this project" });
  await askUntil(page, () => expect(sent.getByRole("row", { name: /fit_sn waiting cpu/ })).toBeVisible({ timeout: 1000 }));
  await expect(dock(page).getByText("Others with more priority go first.")).toBeVisible();
  unlinkSync(join(app.cluster, "hold"));
  await askUntil(page, () => expect(sent.getByRole("row", { name: /fit_sn finished/ })).toBeVisible({ timeout: 1000 }));
  await dock(page).getByText("What it printed").click();
  await expect(dock(page).getByText("rows read")).toBeVisible();
  const made = join(app.fixture.projectDir, "results", "out.txt");
  expect(existsSync(made)).toBe(false);
  await dock(page).getByRole("button", { name: "Bring its files…" }).click();
  await page.getByRole("button", { name: "Bring 1 file" }).click();
  await expect(dock(page).getByText("1 is in the project")).toBeVisible();
  expect(readFileSync(made, "utf8")).toBe("one\none\n");
  await dock(page).getByRole("button", { name: "Open its files" }).click();
  await expect(page.getByRole("tab", { name: "out.txt" })).toBeVisible();
  // Its folder there is deleted only when the person ticks it, and what was brought stays.
  await page.goto(`${app.origin}/index.html#/computers`);
  const there = () => readdirSync(join(app.cluster, "scratch", "kq")).length;
  expect(there()).toBe(1);
  await sent.getByRole("button", { name: "fit_sn" }).click();
  await dock(page).getByRole("button", { name: "Take out of the list…" }).click();
  const asked = window(page, "Take it out of the list?");
  await expect(asked).toContainText("It made 1 file, and 1 of them are in the project; those stay.");
  await asked.getByRole("checkbox", { name: `Delete its folder on ${NAME} too` }).check();
  await asked.getByRole("button", { name: "Take it out" }).click();
  await expect(sent).toHaveCount(0);
  expect(there()).toBe(0);
  expect(existsSync(made)).toBe(true);
});

test("a script runs there with the packages of the project, which are sent once and can be deleted", async ({ page, app }) => {
  await openSweep(page, app, 'import os\nprint("with the packages:", os.environ.get("KQ_SENT"))\n');
  await askFar(page);
  const packages = page.getByRole("combobox", { name: "Packages" });
  await expect(packages.locator("option:checked")).toHaveText(`Those of ${NAME}`);
  await packages.selectOption({ label: "Those of this project (fatigue-fe)" });
  await expect(page.getByText(/^The environment goes there the first time/)).toBeVisible();
  await page.getByRole("button", { name: "Send the job" }).click();
  await dock(page).getByRole("article", { name: "fit_sn" }).getByRole("link", { name: NAME }).click();
  const sent = main(page).getByRole("table", { name: "Sent from this project" });
  await askUntil(page, () => expect(sent.getByRole("row", { name: /fit_sn finished/ })).toBeVisible({ timeout: 1000 }));
  await dock(page).getByText("What it printed").click();
  await expect(dock(page).getByText("with the packages: yes")).toBeVisible();
  await dock(page).getByText("Details", { exact: true }).click();
  await expect(dock(page).getByText("fatigue-fe, with the versions it had when it was sent")).toBeVisible();
  // The next one is offered the same, and nothing has to be sent.
  await page.goto(`${app.origin}/index.html#/notebook`);
  await openScript(page);
  await menu(page, "Ways to run", "Run as a job…");
  await page.getByRole("combobox", { name: "Where it runs" }).selectOption(NAME);
  await expect(packages.locator("option:checked")).toHaveText("Those of this project (fatigue-fe)");
  await expect(page.getByText("The environment is there already.")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.goto(`${app.origin}/index.html#/computers`);
  const there = join(app.cluster, "scratch", "kq", "environments");
  expect(existsSync(there)).toBe(true);
  await page.getByRole("tab", { name: "Details" }).click();
  await main(page).getByRole("button", { name: "Delete them…" }).click();
  await window(page, "Delete the environments there?").getByRole("button", { name: "Delete them" }).click();
  await expect(main(page).getByText("Environments there")).toHaveCount(0);
  expect(existsSync(there)).toBe(false);
});

test("only the job that was sent from here is stopped", async ({ page, app }) => {
  await openSweep(page, app, 'import time\nprint("begun", flush=True)\ntime.sleep(60)\n');
  await askFar(page);
  await page.getByRole("button", { name: "Send the job" }).click();
  await expect(dock(page).getByRole("article", { name: "fit_sn" })).toBeVisible();
  await page.goto(`${app.origin}/index.html#/computers`);
  const sent = main(page).getByRole("table", { name: "Sent from this project" });
  await askUntil(page, () => expect(sent.getByRole("row", { name: /fit_sn running/ })).toBeVisible({ timeout: 1000 }));
  await dock(page).getByRole("button", { name: "Stop the job…" }).click();
  await expect(window(page, "Stop this job?")).toContainText("Your other jobs are not touched.");
  await window(page, "Stop this job?").getByRole("button", { name: "Stop the job" }).click();
  await expect(sent.getByRole("row", { name: /fit_sn stopped/ })).toBeVisible();
  expect(cancelled(app)).toMatch(/^\d+$/);
  expect(["11400001", "11400002"]).not.toContain(cancelled(app));
  await expect(main(page).getByRole("table", { name: "Others of your account" }).getByRole("row")).toHaveCount(3);
});

test("one that ran out of memory is sent again with more, and a silent computer is not guessed", async ({ page, app }) => {
  await openSweep(page, app, "raise SystemExit(137)\n");
  await askFar(page);
  await page.getByRole("textbox", { name: "Memory, in GB" }).fill("2");
  await page.getByRole("button", { name: "Send the job" }).click();
  await expect(dock(page).getByRole("article", { name: "fit_sn" })).toBeVisible();
  await page.goto(`${app.origin}/index.html#/computers`);
  await askUntil(page, () => expect(dock(page).getByText(/It ran out of memory .* it had 2 GB/)).toBeVisible({ timeout: 1000 }));
  await dock(page).getByRole("button", { name: "Send it again…" }).click();
  const again = window(page, "Run fit_sn.py as a job");
  await expect(again.getByRole("combobox", { name: "Where it runs" })).toHaveValue(NAME);
  await expect(again.getByRole("textbox", { name: "Memory, in GB" })).toHaveValue("2");
  script(app, "import time\ntime.sleep(60)\n");
  await again.getByRole("textbox", { name: "Memory, in GB" }).fill("8");
  await again.getByRole("button", { name: "Send the job" }).click();
  await expect(dock(page).getByRole("article", { name: "fit_sn" })).toHaveCount(2);
  await page.goto(`${app.origin}/index.html#/computers`);
  const sent = main(page).getByRole("table", { name: "Sent from this project" });
  await askUntil(page, () => expect(sent.getByRole("row", { name: /fit_sn running/ })).toBeVisible({ timeout: 1000 }));
  writeFileSync(join(app.cluster, "down"), "");
  await main(page).getByRole("button", { name: "Ask now" }).click();
  await expect(main(page).getByRole("status")).toContainText(/has not answered since .*Connection timed out/);
  await expect(sent.getByRole("row", { name: /fit_sn not known/ })).toBeVisible();
  await expect(dock(page).getByRole("button", { name: "Stop the job…" })).toHaveCount(0);
  unlinkSync(join(app.cluster, "down"));
  await askUntil(page, () => expect(dock(page).getByRole("button", { name: "Stop the job…" })).toBeVisible({ timeout: 1000 }));
  await dock(page).getByRole("button", { name: "Stop the job…" }).click();
  await window(page, "Stop this job?").getByRole("button", { name: "Stop the job" }).click();
  await expect(sent.getByRole("row", { name: /fit_sn stopped/ })).toBeVisible();
  // Taken out, nothing changes there.
  await main(page).getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Take it out…" }).click();
  await window(page, `Take ${NAME} out?`).getByRole("button", { name: "Take it out" }).click();
  await expect(page.getByRole("heading", { name: "Run on another computer" })).toBeVisible();
});

test("a job is sent to a machine of Google Colab, which is given back when it ends, and what it made is brought", async ({ page, app }) => {
  const colab = join(app.cluster, "colab");
  await openSweep(page, app, 'import os\nos.makedirs("results", exist_ok=True)\nopen("results/out.txt", "w").write("made there")\nprint("trained")\n');
  await page.goto(`${app.origin}/index.html#/computers`);
  await page.getByRole("button", { name: "Add a computer" }).click();
  const adding = window(page, "Add a computer");
  // Nobody is signed in: it is done here, with the code of the page of Google.
  writeFileSync(join(colab, "out"), "");
  await adding.getByRole("combobox", { name: "What it is" }).selectOption("Google Colab");
  // It is looked at as soon as it is chosen, and says the step that is left.
  await expect(adding.getByRole("listitem").filter({ hasText: "The program of Google, colab" })).toContainText("It is here");
  // Google is never asked by a test.
  await page.context().route("https://accounts.google.com/**", (route) => route.fulfill({ body: "Your code" }));
  const [google] = await Promise.all([page.waitForEvent("popup"), adding.getByRole("button", { name: "Continue in the browser" }).click()]);
  await expect(google.getByText("Your code")).toBeVisible();
  await google.close();
  const code = adding.getByRole("textbox", { name: "The code of the page" });
  await expect(code).toBeFocused();
  await code.fill("4/old");
  await code.press("Enter");
  await expect(adding.getByRole("alert")).toContainText("Google did not take that code.");
  const again = adding.getByRole("button", { name: "Open the page again" });
  await expect(again).toBeFocused();
  await Promise.all([page.waitForEvent("popup").then((tab) => tab.close()), again.click()]);
  await code.fill("4/right");
  await adding.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(adding.getByText("You are signed in.")).toBeVisible();
  await expect(adding.getByText("It is here, 0.8.1.")).toBeVisible();
  await expect(adding.getByRole("textbox", { name: "Lines before each job" })).toBeFocused();
  await adding.getByRole("button", { name: "Add it" }).click();
  await expect(main(page).getByRole("heading", { name: "Google Colab" })).toBeVisible();

  await openApp(page, app, "#/notebook");
  await openScript(page);
  const send = async (machine: string) => {
    await menu(page, "Ways to run", "Run as a job…");
    await page.getByRole("combobox", { name: "Where it runs" }).selectOption("Google Colab");
    await expect(page.getByRole("textbox", { name: "Cores" })).toHaveCount(0);
    await page.getByRole("combobox", { name: "Machine" }).selectOption(machine);
    await page.getByRole("button", { name: "Send the job" }).click();
  };
  await send("T4");
  await expect(dock(page).getByRole("article", { name: "fit_sn" })).toHaveCount(1);
  await send("A100");
  await expect(dock(page).getByRole("article", { name: "fit_sn" })).toHaveCount(2);
  await page.goto(`${app.origin}/index.html#/computers`);
  await page.getByRole("option", { name: /Google Colab/ }).click();
  const sent = main(page).getByRole("table", { name: "Sent from this project" });
  await askUntil(page, () => expect(sent.getByRole("row", { name: /fit_sn finished T4/ })).toBeVisible({ timeout: 1000 }));
  await sent.getByRole("row", { name: /fit_sn not sent A100/ }).getByRole("button").click();
  await expect(dock(page).getByText(/Colab did not take it.*Backend rejected accelerator 'A100'/)).toBeVisible();
  await sent.getByRole("row", { name: /fit_sn finished T4/ }).getByRole("button").click();
  await expect(dock(page).getByText("It is on this computer, and not in the project yet.")).toBeVisible();
  // Only the machine that is not ours goes on.
  expect(readdirSync(join(colab, "machines"))).toEqual(["mine"]);
  await dock(page).getByRole("button", { name: "Bring its files…" }).click();
  await page.getByRole("button", { name: "Bring 1 file" }).click();
  await expect(dock(page).getByText("1 is in the project")).toBeVisible();
  expect(readFileSync(join(app.fixture.projectDir, "results", "out.txt"), "utf8")).toBe("made there");
});

test("a computer with no queue runs a script at once, and all that the script started ends with it", async ({ page, app }) => {
  await seedAnalysis(app, "script");
  script(app, 'import subprocess, time\nsubprocess.Popen(["sleep", "60"])\nprint("begun", flush=True)\ntime.sleep(60)\n');
  await openApp(page, app, "#/computers");
  await main(page).getByRole("button", { name: "Add a computer" }).click();
  const adding = window(page, "Add a computer");
  await adding.getByRole("textbox", { name: "Server" }).fill("plain");
  await adding.getByRole("button", { name: "Connect" }).click();
  await expect(adding.getByText(/It has no queue: a job starts at once\. .*\d+ cores? and \d+ GB of memory\./)).toBeVisible();
  await adding.getByRole("button", { name: "Add it" }).click();
  await expect(main(page).getByRole("heading", { name: "plain" })).toBeVisible();
  await page.getByRole("tab", { name: "Computer" }).click();
  await expect(main(page).getByText(/^\d+ GB, \d+ GB free$/)).toBeVisible();

  await openApp(page, app, "#/notebook");
  await openScript(page);
  await menu(page, "Ways to run", "Run as a job…");
  await page.getByRole("combobox", { name: "Where it runs" }).selectOption("plain");
  await expect(page.getByText(/^It starts at once\. It has \d+ cores?/)).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Queue" })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Memory, in GB" })).toHaveCount(0);
  await page.getByRole("textbox", { name: "Cores" }).fill("1");
  await page.getByRole("button", { name: "Send the job" }).click();
  await expect(dock(page).getByRole("article", { name: "fit_sn" })).toBeVisible();
  await page.goto(`${app.origin}/index.html#/computers`);
  const sent = main(page).getByRole("table", { name: "Sent from this project" });
  await askUntil(page, () => expect(sent.getByRole("row", { name: /fit_sn running 1/ })).toBeVisible({ timeout: 1000 }));
  await dock(page).getByRole("button", { name: "Stop the job…" }).click();
  await window(page, "Stop this job?").getByRole("button", { name: "Stop the job" }).click();
  await expect(sent.getByRole("row", { name: /fit_sn stopped 1/ })).toBeVisible();
});

test("the jobs of the account are held, moved, let go, ended and sent again from the page", async ({ page, app }) => {
  const study = join(app.cluster, "scratch", "wake");
  mkdirSync(study);
  writeFileSync(join(study, "fine.slurm"), "#!/bin/bash\n#SBATCH -J wake_fine_05\n#SBATCH -p cpu\n#SBATCH -t 02:00:00\n#SBATCH -o %x-%j.out\necho level ${LEVEL:-1} of $1\n");
  await seedAnalysis(app, "script");
  await add(app);
  const hold = join(app.cluster, "hold");
  writeFileSync(hold, "");
  await app.call("computers.again", { name: NAME, folder: study, line: "sbatch fine.slurm 7" });
  await openApp(page, app, "#/computers");
  const others = main(page).getByRole("table", { name: "Others of your account" });
  const row = (words: RegExp) => others.getByRole("row", { name: words });
  await others.getByRole("button", { name: "wake_fine_05" }).click();
  const job = dock(page).getByRole("article", { name: "wake_fine_05" });
  await expect(job).toContainText("Others with more priority go first.");
  await job.getByRole("button", { name: "Hold" }).click();
  await expect(row(/wake_fine_05 held cpu/)).toBeVisible();
  await job.getByRole("button", { name: "Change…" }).click();
  const change = window(page, "Change wake_fine_05");
  const time = change.getByRole("textbox", { name: "Longest time" });
  await expect(time).toHaveValue("2");
  await expect(change.getByRole("button", { name: "Change it" })).toBeDisabled();
  await change.getByRole("combobox", { name: "Queue" }).selectOption("short");
  await expect(change.getByText("short gives 20 minutes at most.")).toBeVisible();
  await expect(change.getByRole("button", { name: "Change it" })).toBeDisabled();
  await change.getByRole("combobox", { name: "Unit of the time" }).selectOption("minutes");
  await time.fill("10");
  await page.keyboard.press("Enter");
  await expect(change).toHaveCount(0);
  await expect(row(/wake_fine_05 held short/)).toBeVisible();
  await job.getByRole("button", { name: "Let it go" }).click();
  await expect(job.getByRole("button", { name: "Hold" })).toBeVisible();
  unlinkSync(hold);
  // It ends, and the page stays on it with what it printed.
  await askUntil(page, () => expect(job.getByRole("button", { name: "Send it again…" })).toBeVisible({ timeout: 800 }));
  await expect(job).toContainText("level 1 of 7");
  await job.getByRole("button", { name: "Send it again…" }).click();
  const again = window(page, "Send wake_fine_05 again");
  await expect(again.getByRole("textbox")).toHaveValue("sbatch fine.slurm 7");
  await again.getByRole("textbox").fill("LEVEL=3 sbatch fine.slurm 7");
  await again.getByRole("button", { name: "Send it" }).click();
  const ended = main(page).getByRole("table", { name: "Ended in the last 7 days" });
  await askUntil(page, () => expect(ended.getByRole("row", { name: /wake_fine_05 finished/ })).toHaveCount(2, { timeout: 800 }));
  await ended.getByRole("button", { name: "wake_fine_05" }).first().click();
  await expect(job).toContainText("level 3 of 7");
  // Of the others, only the one that is chosen is ended.
  await others.getByRole("button", { name: "wake_fine_04" }).click();
  await dock(page).getByRole("button", { name: "Stop the job…" }).click();
  await window(page, "Stop this job?").getByRole("button", { name: "Stop the job" }).click();
  await expect(ended.getByRole("row", { name: /wake_fine_04 stopped/ })).toBeVisible();
  expect(cancelled(app)).toBe("11400002");
  await expect(row(/wake_fine_03 running/)).toBeVisible();
});
