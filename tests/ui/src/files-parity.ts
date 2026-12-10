import { appendFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { type LibraryApp, TINY_PNG } from "./library-app.ts";

/**
 * The first rows of files.html, sorted by cycles; the other rows of the 48 are generated after them.
 * Columns: coupon_id, batch, stress_max_mpa, r_ratio, cycles, failure_mode, temp_c.
 */
const SHOWN = [
  "BJ-B2-07,B2,61.5,0.1,0,interface,23.1",
  "BJ-B2-11,B2,58.0,0.1,0,,",
  "BJ-B1-03,B1,60.0,0.1,4870,interface,23.0",
  "BJ-B2-02,B2,56.0,0.1,9320,interface,23.2",
  "BJ-B3-01,B3,54.0,0.1,15610,interface,22.9",
  "BJ-B1-05,B1,52.0,0.1,22940,cohesive,23.0",
  "BJ-B2-05,B2,50.0,0.1,38400,interface,23.1",
  "BJ-B3-06,B3,48.0,0.1,61250,interface,23.3",
  "BJ-B3-04,B3,46.0,0.1,97800,cohesive,23.3",
  "BJ-B1-02,B1,44.0,0.1,154300,interface,23.0",
  "BJ-B1-04,B1,42.0,0.1,301900,interface,23.1",
  "BJ-B3-10,B3,40.0,0.1,389100,substrate,23.4",
  "BJ-B1-01,B1,38.0,0.1,523400,cohesive,22.9",
  "BJ-B2-09,B2,36.0,0.1,1204000,substrate,23.2",
];

/** 48 rows and 7 columns, as files.html shows them. Generated rows only fill the count; the mockup draws 14. */
export function couponsCsv(): string {
  const rows = [...SHOWN];
  for (let index = rows.length; index < 48; index++) {
    const batch = `B${(index % 3) + 1}`;
    const stress = (36 + (index % 11) * 2.5).toFixed(1);
    const mode = index % 4 === 0 ? "cohesive" : index % 7 === 0 ? "substrate" : "interface";
    rows.push(
      `BJ-${batch}-${String(index).padStart(2, "0")},${batch},${stress},0.1,${1_300_000 + index * 1000},${mode},${index === 20 || index === 33 ? "" : "23.2"}`,
    );
  }
  return `coupon_id,batch,stress_max_mpa,r_ratio,cycles,failure_mode,temp_c\n${rows.join("\n")}\n`;
}

/** The sample project of files.html: the 7-column coupons table and an image to keep open beside it. */
export async function seedFilesParity(app: LibraryApp): Promise<void> {
  const project = app.fixture.projectDir;
  await mkdir(join(project, "figures"), { recursive: true });
  await writeFile(join(project, "data", "coupons.csv"), couponsCsv());
  await writeFile(join(project, "figures", "setup.png"), Buffer.from(TINY_PNG, "base64"));
}

/** The state files.html draws: coupons.csv and setup.png are open, and coupons.csv is the one being read. */
export async function openFilesParity(page: Page): Promise<void> {
  const tree = page.getByRole("tree", { name: "Project files" });
  await tree.getByRole("treeitem", { name: /^data\// }).click();
  await tree.getByRole("treeitem", { name: /^coupons\.csv/ }).click();
  await tree.getByRole("treeitem", { name: /^figures\// }).click();
  await tree.getByRole("treeitem", { name: /^setup\.png/ }).click();
  await page.getByRole("tab", { name: /^setup\.png/ }).waitFor();
  await tree.getByRole("treeitem", { name: /^coupons\.csv/ }).click();
  await page.getByRole("heading", { level: 1, name: /coupons\.csv/ }).waitFor();
}

/** The 19 lines of files-text.html's batch-notes.txt. */
export const BATCH_NOTES = [
  "batch-notes.txt",
  "Blade fatigue study: coupon batches",
  "",
  "B1  cast 2026-03-02, resin lot R-4417, cured 16 h at 23 C",
  "B2  cast 2026-03-09, resin lot R-4417, cured 16 h at 23 C",
  "B3  cast 2026-03-16, resin lot R-4502 (new lot), cured 16 h at 23 C",
  "",
  "Surface preparation",
  "  grit blast, acetone wipe, bond within 30 min",
  "  B2 coupons 07 and 11 were bonded after 50 min: aborted at load-up",
  "",
  "Test frame",
  "  servo-hydraulic, 25 kN cell, R = 0.1, 5 Hz",
  "  grips re-aligned before B2; alignment check sheet in figures/setup.png",
  "",
  "Open questions",
  "  - is the resin lot change visible in the B3 scatter?",
  "  - re-test BJ-B2-07 and BJ-B2-11 or leave them out of the fit?",
  "  - humidity was not logged for B1",
  "",
].join("\n");

/** A log above the 2 MB edit limit: 41 872 lines, 3.4 MB, as files-text.html's too-large state. */
export function rawLog(): string {
  const lines: string[] = [];
  for (let cycle = 1; cycle <= 41_872; cycle++)
    lines.push(
      `2026-03-18T09:41:${String(7 + Math.floor(cycle / 4) % 50).padStart(2, "0")}Z  frame1  cycle=${String(cycle).padStart(6, "0")}  load_kn=${(10 + (cycle % 5) / 100).toFixed(2)}  disp_mm=${(0.311 + (cycle % 4) / 1000).toFixed(3)}  ${"-".repeat(5)}`,
    );
  return `${lines.join("\n")}\n`;
}

export type FilesTextState = "conflict" | "edit" | "too-large";

/** data/batch-notes.txt, and for the too-large state data/raw-log.txt, written into the sample project. */
export async function seedFilesTextParity(app: LibraryApp, state: FilesTextState): Promise<void> {
  await seedFilesParity(app);
  const data = join(app.fixture.projectDir, "data");
  await writeFile(join(data, "batch-notes.txt"), BATCH_NOTES);
  if (state === "too-large") await writeFile(join(data, "raw-log.txt"), rawLog());
}

const ownerTree = (page: Page) => page.getByRole("tree", { name: "Project files" });

/**
 * The states files-text.html draws, reached the way a person reaches them: coupons.csv then batch-notes.txt are opened;
 * in `edit` the notes are typed in (the tab gets its dot), in `conflict` the file also changes outside, and in
 * `too-large` raw-log.txt is opened after batch-notes.txt.
 */
export async function openFilesTextParity(page: Page, projectDir: string, state: FilesTextState): Promise<void> {
  const tree = ownerTree(page);
  await tree.getByRole("treeitem", { name: /^data\// }).click();
  await tree.getByRole("treeitem", { name: /^coupons\.csv/ }).click();
  await page.getByRole("tab", { name: /^coupons\.csv/ }).waitFor();
  await tree.getByRole("treeitem", { name: /^batch-notes\.txt/ }).click();
  if (state === "too-large") {
    await tree.getByRole("treeitem", { name: /^raw-log\.txt/ }).click();
    await page.getByRole("textbox", { name: "raw-log.txt, read-only" }).waitFor({ state: "attached" });
    return;
  }
  const editor = page.getByRole("textbox", { name: "batch-notes.txt", exact: true });
  await editor.waitFor({ state: "attached" });
  // The caret is on line 13, at the end of the line, as the mockup draws it.
  await editor.focus();
  await page.keyboard.press("Control+Home");
  for (let line = 0; line < 12; line++) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.type(" ");
  await page.getByRole("tab", { name: /^batch-notes\.txt/ }).locator(".mod-dot").waitFor();
  if (state === "edit") return;
  appendFileSync(join(projectDir, "data", "batch-notes.txt"), "  - checked outside\n");
  await page.getByRole("alert").filter({ hasText: "The file changed outside the app" }).waitFor({ timeout: 15_000 });
}

/** data/batch-notes.txt and data/frame-log.bin (212 kB, with NUL bytes so the server reads it as binary), as files-media.html#binary. */
export async function seedFilesBinaryParity(app: LibraryApp): Promise<void> {
  await seedFilesParity(app);
  const data = join(app.fixture.projectDir, "data");
  await writeFile(join(data, "batch-notes.txt"), BATCH_NOTES);
  await writeFile(join(data, "frame-log.bin"), Buffer.alloc(212_000, 0));
}

/** files-media.html#binary: the binary file is opened after coupons.csv, as a person opens it from the tree. */
export async function openFilesBinaryParity(page: Page): Promise<void> {
  const tree = ownerTree(page);
  await tree.getByRole("treeitem", { name: /^data\// }).click();
  await tree.getByRole("treeitem", { name: /^coupons\.csv/ }).click();
  await page.getByRole("tab", { name: /^coupons\.csv/ }).waitFor();
  await tree.getByRole("treeitem", { name: /^frame-log\.bin/ }).click();
  await page.getByText("Files cannot show this file.").waitFor();
}

export type FilesCsvState =
  | "edit"
  | "text"
  | "conflict"
  | "select"
  | "find"
  | "rename"
  | "cell"
  | "row"
  | "column"
  | "corner";

/** The sample project of files-csv-sheet.html: the same coupons table and image as files.html. */
export async function seedFilesCsvParity(app: LibraryApp): Promise<void> {
  await seedFilesParity(app);
}

// The grid is Jspreadsheet CE (ADR-0060, "CSV table: Jspreadsheet CE"): cells are td[data-x][data-y], heads thead td[data-x].
const csvCell = (page: Page, row: number, col: number) => page.locator(`.sheet-host tbody td[data-x="${col}"][data-y="${row}"]`);
const csvHead = (page: Page, col: number) => page.locator(`.sheet-host thead tr:first-child td[data-x="${col}"]`);
const csvMenu = (page: Page, item: string) => page.locator(".jcontextmenu > div:not(.header)", { hasText: item }).first();

/** files.html draws the table sorted by cycles, ascending: a person sorts from the head's context menu. */
export async function sortByCycles(page: Page): Promise<void> {
  await csvHead(page, 4).click({ button: "right" });
  await csvMenu(page, "Sort ascending").click();
  await page.getByText("Sorted by").waitFor();
}

/**
 * The states files-csv-sheet.html draws, reached the way a person reaches them: coupons.csv and setup.png are open, the
 * stress of BJ-B1-03 (row 3) is changed to 60.5 (the tab gets its dot), the table is sorted by cycles as files.html
 * draws it, and then `edit` opens that cell again, `text` switches to Text mode with the caret at the end of line 4,
 * `conflict` has the file change outside, and the others select, find, rename a head or open a context menu.
 */
export async function openFilesCsvParity(page: Page, projectDir: string, state: FilesCsvState): Promise<void> {
  await openFilesParity(page);
  const cell = csvCell(page, 2, 2);
  await cell.click();
  await page.keyboard.type("60.5");
  await page.keyboard.press("Enter");
  await page.getByRole("tab", { name: /^coupons\.csv/ }).locator(".mod-dot").waitFor();
  if (state === "text") {
    await page.getByRole("group", { name: "Mode" }).getByRole("button", { name: "Text" }).click();
    const editor = page.getByRole("textbox", { name: "coupons.csv", exact: true });
    await editor.waitFor({ state: "attached" });
    await editor.focus();
    await page.keyboard.press("Control+Home");
    for (let line = 0; line < 3; line++) await page.keyboard.press("ArrowDown");
    await page.keyboard.press("End");
    return;
  }
  await sortByCycles(page);
  await cell.click();
  if (state === "edit") {
    await page.keyboard.press("Enter");
  } else if (state === "conflict") {
    appendFileSync(join(projectDir, "data", "coupons.csv"), "BJ-B3-17,B3,40.0,0.1,1400000,interface,23.2\n");
    await page.getByRole("alert").filter({ hasText: "The file changed outside the app" }).waitFor({ timeout: 15_000 });
  } else if (state === "select") {
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+ArrowRight");
  } else if (state === "find") {
    await page.keyboard.press("Control+f");
    const find = page.getByRole("textbox", { name: "Find in cells" });
    await find.fill("B3");
    await find.press("Enter");
  } else if (state === "rename") {
    await csvHead(page, 5).dblclick();
    await page.getByRole("textbox", { name: "Column name, failure_mode" }).waitFor();
  } else if (state === "cell") {
    await cell.click({ button: "right" });
  } else if (state === "row") {
    await page.locator('.sheet-host tbody td.jss_row[data-y="3"]').click({ button: "right" });
  } else if (state === "column") {
    await csvHead(page, 1).click({ button: "right" });
  } else if (state === "corner") {
    await page.locator(".sheet-host .jss_selectall").click({ button: "right" });
  }
}

export type FilesCloseState = "one" | "many" | "save-failed" | "tab";

/** files-close-unsaved.html: the files-text sample, and sections/results.tex, which the page's third tab holds. */
export async function seedFilesCloseParity(app: LibraryApp): Promise<void> {
  await seedFilesTextParity(app, "edit");
  // The mockup's third tab is sections/results.tex at the project's top: the file is written there, not in the manuscript's folder.
  const sections = join(app.fixture.projectDir, "sections");
  await mkdir(sections, { recursive: true });
  await writeFile(join(sections, "results.tex"), "\\section{Results}\nThe S--N curve of the coupons.\n");
}

/**
 * files-close-unsaved.html: coupons.csv is clean, batch-notes.txt and sections/results.tex have unsaved text, and batch-notes.txt is
 * the tab being read. #one and #save-failed are reached by closing it (Ctrl+W); a save that fails is answered by a stand-in for a
 * full disk, with the page's own words; #many by switching project; #tab by doing nothing more.
 */
export async function openFilesCloseParity(page: Page, projectDir: string, state: FilesCloseState): Promise<void> {
  await openFilesTextParity(page, projectDir, "edit");
  const tree = ownerTree(page);
  await tree.getByRole("treeitem", { name: /^sections\// }).click();
  await tree.getByRole("treeitem", { name: /^results\.tex/ }).click();
  const results = page.getByRole("textbox", { name: /^results\.tex/ });
  await results.waitFor({ state: "attached" });
  await results.focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" ");
  await page.getByRole("tab", { name: /^results\.tex/ }).locator(".mod-dot").waitFor();
  await page.getByRole("tab", { name: /^batch-notes\.txt/ }).click();
  await page.getByRole("textbox", { name: "batch-notes.txt", exact: true }).waitFor({ state: "attached" });
  if (state === "tab") return;
  if (state === "many") {
    await page.getByTitle("Switch project", { exact: true }).first().click();
    return;
  }
  await page.getByRole("textbox", { name: "batch-notes.txt", exact: true }).focus();
  await page.keyboard.press("Control+w");
  await page.getByRole("alertdialog").waitFor();
  if (state === "one") return;
  await page.getByRole("alertdialog").getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("alertdialog", { name: "batch-notes.txt was not saved" }).waitFor();
}

/** A full disk, as the server would say it, for the one request that writes a file: the stand-in of the #save-failed state. */
export async function stubFullDisk(page: Page): Promise<void> {
  await page.route("**/rpc", async (route) => {
    const body = route.request().postDataJSON() as { id: string; method: string };
    if (body.method !== "files.write") return route.continue();
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ id: body.id, ok: false, error: { code: "io", message: "The disk is full. Free some space, then save again." } }),
    });
  });
}

/** The desktop host answers `project.session`; the web build has no such host, so #many gets a stand-in that names the open project. */
export async function stubDesktopSession(page: Page, projectDir: string, name: string): Promise<void> {
  await page.route("**/rpc", async (route) => {
    const body = route.request().postDataJSON() as { id: string; method: string };
    if (body.method !== "project.session") return route.continue();
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ id: body.id, ok: true, result: { active: { path: projectDir, name }, recent: [], last: null, error: null } }),
    });
  });
}

/** files-tree-actions.html deletes notebooks/, which has files in it: the server refuses it, and the dialog says so. */
export async function seedFilesTreeParity(app: LibraryApp): Promise<void> {
  const notebooks = join(app.fixture.projectDir, "notebooks");
  await mkdir(notebooks, { recursive: true });
  // files-new.html's data/ holds spectrum-blocks.csv beside coupons.csv: the name a rename of coupons.csv cannot take.
  await writeFile(join(app.fixture.projectDir, "data", "spectrum-blocks.csv"), "block,cycles\nB1,1\n");
  await writeFile(join(notebooks, "fatigue-sn-fit.ipynb"), "{}\n");
  await writeFile(join(notebooks, "coupon-cleaning.ipynb"), "{}\n");
}

export type FilesTreeState = "menu" | "rename" | "rename-refused" | "delete-file" | "delete-unsaved" | "delete-folder" | "delete-refused";

/**
 * files-tree-actions.html (an agent draft): coupons.csv is open and selected, as in files-new.html, and the tree is asked for what the page
 * draws: the menu on coupons.csv with Ask the agent open, F2 on it, a name already taken, Del on it, Del on batch-notes.txt (which has text
 * not saved, and a tab of its own), and Del on notebooks/ (which has files in it, so the server refuses it).
 */
export async function openFilesTreeParity(page: Page, state: FilesTreeState): Promise<void> {
  await openFilesParity(page);
  const tree = page.getByRole("tree", { name: "Project files" });
  const row = (name: RegExp) => tree.getByRole("treeitem", { name });
  if (state === "menu") {
    await row(/^coupons\.csv/).click({ button: "right" });
    const menu = page.getByRole("menu", { name: "File tree, data file" });
    await menu.getByRole("menuitem", { name: "Ask the agent" }).hover();
    await page.getByRole("menu", { name: "Ask the agent" }).waitFor();
  } else if (state === "rename" || state === "rename-refused") {
    await row(/^coupons\.csv/).focus();
    await page.keyboard.press("F2");
    const input = page.getByRole("textbox", { name: "Rename coupons.csv" });
    await input.waitFor();
    if (state === "rename-refused") {
      await input.fill("spectrum-blocks.csv");
      await input.press("Enter");
      await page.getByRole("alert").filter({ hasText: "already exists" }).waitFor();
    }
  } else if (state === "delete-file") {
    await row(/^coupons\.csv/).focus();
    await page.keyboard.press("Delete");
    await page.getByRole("alertdialog", { name: "Delete coupons.csv?" }).waitFor();
  } else if (state === "delete-unsaved") {
    await row(/^batch-notes\.txt/).click();
    const notes = page.getByRole("textbox", { name: "batch-notes.txt", exact: true });
    await notes.waitFor({ state: "attached" });
    await notes.focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" ");
    await page.getByRole("tab", { name: /^batch-notes\.txt/ }).locator(".mod-dot").waitFor();
    await page.getByRole("tab", { name: /^coupons\.csv/ }).click();
    await page.getByRole("heading", { level: 1, name: /coupons\.csv/ }).waitFor();
    await row(/^batch-notes\.txt/).focus();
    await page.keyboard.press("Delete");
    await page.getByRole("alertdialog", { name: "Delete batch-notes.txt?" }).waitFor();
  } else {
    await row(/^notebooks\//).focus();
    await page.keyboard.press("Delete");
    const dialog = page.getByRole("alertdialog", { name: "Delete notebooks/?" });
    await dialog.waitFor();
    if (state === "delete-refused") {
      await dialog.getByRole("button", { name: "Delete", exact: true }).click();
      await dialog.getByRole("alert").waitFor();
    }
  }
}
