import { createHash } from "node:crypto";
import { chmod, lstat, mkdir, mkdtemp, readdir, readFile, readlink, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect as baseExpect, type Page, test } from "@playwright/test";
import { LEGACY_LAYOUT, layoutPath, layoutRelative } from "@kinquiria/workbench-server";
import { root } from "./fixtures.ts";
import { legacyTwin } from "./legacy-twin.ts";
import { captureWindow, chooseNativeFolder, launchStartup, startupPage } from "./startup-electron.ts";

// ADR-0067 d.8 on the real Electron app and the real server: an old-layout project is shown what migrating it does,
// and only a confirmation changes it. The rehearsal at the end opens the migrated demo project and looks at it.
const expect = baseExpect.configure({ timeout: 30_000 });
const shots = join(root, "tests/ui/test-results/project-migration");
const NOW = () => new Date("2026-12-08T12:00:00Z");

/** Every file, folder and link of a project, by path, with what identifies its content. */
async function tree(base: string, path = ""): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const name of (await readdir(join(base, path))).sort()) {
    // The index is made again from the project's own files while it is open: it is not one of them.
    if (name.startsWith("project-index.sqlite")) continue;
    const rel = path === "" ? name : `${path}/${name}`;
    const stat = await lstat(join(base, rel));
    if (stat.isSymbolicLink()) out[rel] = `link:${await readlink(join(base, rel))}`;
    else if (stat.isDirectory()) Object.assign(out, { [rel]: "dir" }, await tree(base, rel));
    else out[rel] = createHash("sha256").update(await readFile(join(base, rel))).digest("hex");
  }
  return out;
}

const hash = (page: Page, route: string) => page.evaluate((to) => { location.hash = to; }, route);

async function openFolder(app: Awaited<ReturnType<typeof launchStartup>>, page: Page, folder: string) {
  await chooseNativeFolder(app, folder);
  const welcome = page.getByRole("main", { name: "Welcome", exact: true });
  if (await welcome.isVisible()) await welcome.getByRole("button", { name: "Open project…", exact: true }).click();
  else {
    await page.getByTitle("Switch project", { exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Open project…", exact: true }).click();
  }
}

test("an earlier project is shown what migrating it does; cancelling changes nothing; confirming migrates it and opens it", { tag: "@real" }, async ({}, info) => {
  const dir = await mkdtemp(join(tmpdir(), "wb-migration-"));
  const theme = info.project.name;
  await mkdir(shots, { recursive: true });
  let app: Awaited<ReturnType<typeof launchStartup>> | undefined;
  try {
    const old = await legacyTwin(join(dir, "twin"), NOW);
    const before = await tree(old);
    // The old layout is really there, from the table.
    expect(Object.keys(before)).toContain(LEGACY_LAYOUT.projectFile);
    expect(Object.keys(before)).toContain(`${LEGACY_LAYOUT.notes}/reading-okonkwo.md`);
    expect(Object.keys(before)).toContain(`${LEGACY_LAYOUT.keptOutputRecords}/fit.artifact.json`);
    app = await launchStartup(dir, join(dir, "global", "libraries.json"));
    const page = await startupPage(app, theme);
    await expect(page.getByRole("main", { name: "Welcome", exact: true })).toBeVisible();

    // The confirmation: what moves, what is rewritten, what stays, the safety note. Nothing is changed yet.
    await openFolder(app, page, old);
    const dialog = page.getByRole("dialog", { name: "Update this project" });
    await expect(dialog).toBeVisible();
    const moves = dialog.locator("details").filter({ hasText: "What moves" });
    await moves.locator("summary").click();
    for (const label of ["Notes", "Proposals", "Kept outputs", "Records of kept outputs", "Description of the project"]) await expect(moves.getByText(label, { exact: true })).toBeVisible();
    const links = dialog.locator("details").filter({ hasText: "Links that are updated" });
    await links.locator("summary").click();
    for (const label of ["Links to notes in maps", "Figures in notes"]) await expect(links.getByText(label, { exact: true })).toBeVisible();
    await expect(dialog).toContainText("Your own files and folders are not moved, renamed or changed.");
    await expect(dialog).toContainText("A copy of every file it changes is kept first.");
    await captureWindow(app, join(shots, `confirm-${theme}.png`));
    expect(await tree(old)).toEqual(before);

    // Cancel: nothing opens and nothing changes.
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("main", { name: "Welcome", exact: true })).toBeVisible();
    expect(await tree(old)).toEqual(before);

    // Confirm: the project is migrated, and then it opens.
    await openFolder(app, page, old);
    await page.getByRole("dialog", { name: "Update this project" }).getByRole("button", { name: "Update project", exact: true }).click();
    await expect(page.getByRole("navigation", { name: "Activities", exact: true })).toBeVisible();
    const after = await tree(old);
    const record = JSON.parse(await readFile(join(old, ".kinquiria/migration/record.json"), "utf8"));
    const listing = accounted(before, after, record);
    await writeFile(join(shots, `tree-before-after-${theme}.txt`), listing);
    expect(listing).not.toMatch(/^LOST/m);
    // The person's files are untouched, byte for byte.
    for (const own of ["analysis", "data", "manuscript", "maps", "papers", "libs"])
      for (const [path, value] of Object.entries(before))
        if (path === own || path.startsWith(`${own}/`)) {
          if (path === "maps/fatigue.canvas") continue; // its note node is rewritten, checked below
          expect(after[path], path).toBe(value);
        }
    // What the application made is where the adopted layout says, and the old places are empty.
    expect(await readdir(old).then((names) => names.sort())).toEqual([".kinquiria", "analysis", "data", "libs", "manuscript", "maps", "papers"]);
    expect(Object.keys(after)).toContain(".kinquiria/notes/reading-okonkwo.md");
    expect(Object.keys(after)).toContain(".kinquiria/kept-outputs/fit.artifact.json");
    expect(after[layoutRelative("keptOutputs", "fit.png")]).toBe(before["artifacts/fit.png"]);
    expect(Object.keys(after)).toContain(".kinquiria/migration/record.json");
    expect(Object.keys(after)).not.toContain(".kinquiria/migration/journal.json");
    expect(await readFile(layoutPath(old, "notes", "kept-figure.md"), "utf8")).toContain("](../kept-outputs/files/fit.png)");
    expect(await readFile(join(old, "maps/fatigue.canvas"), "utf8")).toContain(".kinquiria/notes/reading-okonkwo.md");
    await captureWindow(app, join(shots, `start-${theme}.png`));

    // The migrated project is a project: its notes, library, maps and notebooks are there.
    await hash(page, "#/map");
    await expect(page.getByRole("main", { name: /Map/ })).toBeVisible();
    await expect(page.getByText("Missing file")).toHaveCount(0);
    await captureWindow(app, join(shots, `map-${theme}.png`));
    await hash(page, "#/notebook");
    await expect(page.getByRole("list", { name: "Notebooks", exact: true }).getByRole("link", { name: /coupons/ })).toBeVisible();
    await captureWindow(app, join(shots, `notebook-${theme}.png`));
    await hash(page, "#/library");
    await expect(page.getByText("Thesis", { exact: false }).first()).toBeVisible();
    await captureWindow(app, join(shots, `library-${theme}.png`));

    // Opening it again does not ask again.
    await app.close();
    app = await launchStartup(dir, join(dir, "global", "libraries.json"));
    const again = await startupPage(app, theme);
    await again.getByRole("list", { name: "Recent projects" }).getByRole("listitem").first().getByRole("button").click();
    await expect(again.getByRole("navigation", { name: "Activities", exact: true })).toBeVisible();
    // The index of the vocabulary is derived data, made when the first page asks for the vocabulary (ADR-0030).
    const index = ".kinquiria/project-index.sqlite";
    const kept = (files: Record<string, string>) => Object.fromEntries(Object.entries(files).filter(([path]) => path !== index));
    expect(kept(await tree(old))).toEqual(kept(after));
  } finally {
    await app?.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("a migration that cannot finish says so, and the folder is as it was; one that cannot start says why", { tag: "@real" }, async ({}, info) => {
  const dir = await mkdtemp(join(tmpdir(), "wb-migration-fail-"));
  const theme = info.project.name;
  await mkdir(shots, { recursive: true });
  let app: Awaited<ReturnType<typeof launchStartup>> | undefined;
  try {
    const failing = await legacyTwin(join(dir, "twin"), NOW);
    const blocked = await legacyTwin(join(dir, "blocked"), NOW);
    await mkdir(join(blocked, ".kinquiria", "notes"), { recursive: true });
    await writeFile(join(blocked, ".kinquiria", "notes", "theirs.md"), "already here\n");
    const failingBefore = await tree(failing);
    const blockedBefore = await tree(blocked);
    app = await launchStartup(dir, join(dir, "global", "libraries.json"));
    const page = await startupPage(app, theme);
    await expect(page.getByRole("main", { name: "Welcome", exact: true })).toBeVisible();

    // It cannot start: a name it would write exists. The reason is listed, and only Cancel is offered.
    await openFolder(app, page, blocked);
    await expect(page.getByRole("alert").filter({ hasText: "This project cannot be updated" })).toBeVisible();
    await expect(page.locator(".load-reason")).toContainText(".kinquiria/notes already exists, and nothing is overwritten. Nothing in the folder was changed.");
    await expect(page.getByRole("button", { name: "Update project" })).toHaveCount(0);
    await captureWindow(app, join(shots, `blocked-${theme}.png`));
    await page.locator(".load-view").getByRole("button", { name: "Close", exact: true }).click();
    expect(await tree(blocked)).toEqual(blockedBefore);

    // It cannot finish: the folder cannot be written to. Everything is as it was, and the card says so.
    await openFolder(app, page, failing);
    await chmod(failing, 0o555);
    try {
      await page.getByRole("dialog", { name: "Update this project" }).getByRole("button", { name: "Update project", exact: true }).click();
      await expect(page.getByRole("alert").filter({ hasText: "The project could not be updated" })).toBeVisible();
      await expect(page.locator(".load-reason")).toContainText("Nothing in the folder was changed.");
      await captureWindow(app, join(shots, `failed-${theme}.png`));
    } finally {
      await chmod(failing, 0o755);
    }
    expect(await tree(failing)).toEqual(failingBefore);
    // Try again, now that it can: it migrates and opens.
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await expect(page.getByRole("navigation", { name: "Activities", exact: true })).toBeVisible();
    expect(await readdir(failing)).toContain(".kinquiria");
  } finally {
    await app?.close();
    await rm(dir, { recursive: true, force: true });
  }
});

/**
 * Every file of the project before, accounted for after: where it is now (by the migration's own record), whether its
 * bytes are the same, and anything that is neither. A line starting `LOST` is a file nobody can find.
 */
function accounted(before: Record<string, string>, after: Record<string, string>, record: { moves: { from: string; to: string }[]; rewrites: { was: string; file: string }[] }): string {
  const lines: string[] = [];
  const rewritten = new Map(record.rewrites.map((r) => [r.was, r.file]));
  for (const [path, value] of Object.entries(before)) {
    if (value === "dir") continue;
    const move = record.moves.find((m) => path === m.from || path.startsWith(`${m.from}/`));
    const now = move === undefined ? path : `${move.to}${path.slice(move.from.length)}`;
    const same = after[now] === value;
    const how = rewritten.has(path) ? "rewritten" : same ? (move === undefined ? "stays" : "moved") : "CHANGED";
    lines.push(`${after[now] === undefined ? "LOST" : how.padEnd(9)}  ${path}${now === path ? "" : `  ->  ${now}`}`);
  }
  return `${lines.join("\n")}\n`;
}
