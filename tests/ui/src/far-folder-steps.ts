import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { seedAnalysis } from "./analysis-parity.ts";
import { farTree, place } from "./far-folder-parity.ts";
import { type LibraryApp, openApp } from "./library-app.ts";

/** What the journeys of a folder of another computer share: a study that is there, and how a person gets to it. */
const SFTP = ["/usr/libexec/openssh", "/usr/lib/openssh", "/usr/lib/ssh", "/usr/libexec"].some((folder) => existsSync(join(folder, "sftp-server")));
export const FAR_FOLDERS = process.platform === "linux" && SFTP;

export const NAME = "campus-cluster";
export const main = (page: Page) => page.getByRole("main");
export const dialog = (page: Page, name: string) => page.getByRole("dialog", { name }).or(page.getByRole("alertdialog", { name }));

/** A study that lives there, and the application in Analysis. */
export async function study(page: Page, app: LibraryApp, before = ""): Promise<string> {
  await seedAnalysis(app, "script");
  const there = join(app.cluster, "home", "joint");
  mkdirSync(join(there, "scripts"), { recursive: true });
  writeFileSync(join(there, "scripts", "mesh.slurm"), "#!/bin/bash\n#SBATCH -p cpu\n");
  writeFileSync(join(there, "fit_sn.py"), "print('there')\n");
  await app.call("computers.add", { service: "ssh", name: NAME, folder: join(app.cluster, "scratch", "kq"), before });
  await openApp(page, app, "#/notebook");
  return there;
}
export async function choose(page: Page): Promise<void> {
  await place(page, "A folder of another computer…");
  const asked = dialog(page, "Work in a folder of another computer");
  await asked.getByRole("button", { name: "joint", exact: true }).click();
  await expect(asked.getByRole("textbox", { name: "Folder" })).toHaveValue(/\/joint$/);
  await asked.getByRole("button", { name: "Open this folder" }).click();
  await expect(asked).toHaveCount(0);
  await expect(farTree(page, "scripts")).toBeVisible();
}
