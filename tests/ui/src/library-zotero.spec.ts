import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { fixturePdf } from "../../../packages/workbench-server/dist/fixture.js";
import { answerWith, holdEvents, tellPage } from "./answer.ts";
import { openApp, test, watch } from "./library-app.ts";
import { fromZotero, zoteroOf } from "./library-parity.ts";

test("what is read from Zotero waits for review, and later only what changed is offered", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  zoteroOf(app);
  const pdf = join(app.fixture.projectDir, "creep.pdf");
  await writeFile(pdf, fixturePdf("Creep of bonded joints"));
  const [first, second] = app.zotero.items;
  const notes = [{ key: "NOTE0001", data: { note: "<p>The load was too high.</p>" } }];
  const marks = [{ key: "MARK0001", data: { annotationType: "highlight", annotationText: "Creep", annotationComment: "why?", annotationColor: "#5fb236", annotationPosition: JSON.stringify({ pageIndex: 0, rects: [[72, 700, 300, 712]] }) } }];
  app.zotero.items = [{ ...first!, pdf, notes, marks }, { ...second!, pdf: join(app.fixture.projectDir, "gone.pdf") }];
  await openApp(page, app, "#/library");
  await fromZotero(page);
  const dialog = page.getByRole("dialog", { name: "Import from Zotero" });
  await dialog.getByRole("button", { name: "Read 2 references" }).click();
  await expect(page).toHaveURL(/#\/library\/imports$/);
  const report = page.locator("#imported");
  await expect(report).toContainText("Zotero: 2 entries added to this list. 2 notes and marks came with them.");
  await report.getByText("1 PDF could not be copied").click();
  await expect(report).toContainText("Handbook of adhesion");
  await page.getByRole("row", { name: /Creep of bonded joints/ }).click();
  await expect(page.getByText("1 note · 1 mark on the PDF · Themes: Thesis")).toBeVisible();

  app.zotero.items = [app.zotero.items[0]!, { ...second!, version: 2, csl: { ...second!.csl, publisher: "A press" } }];
  await fromZotero(page);
  await expect(dialog.getByRole("radio", { name: /New or changed/ })).toBeChecked();
  await expect(dialog.getByRole("button", { name: "Read 1 reference" })).toBeEnabled();
  await dialog.getByRole("radio", { name: /Everything/ }).check();
  await expect(dialog.getByRole("button", { name: "Read 2 references" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  expect(seen.forbidden).toEqual([]);
});

test("Zotero that is closed is said in words, and is asked again", async ({ page, app }) => {
  await openApp(page, app, "#/library");
  await fromZotero(page);
  const dialog = page.getByRole("dialog", { name: "Import from Zotero" });
  await expect(dialog.getByText("Zotero does not answer. Open it and try again.")).toBeVisible();
  zoteroOf(app);
  await dialog.getByRole("button", { name: "Try again" }).click();
  await dialog.getByRole("combobox", { name: "What to read" }).selectOption({ label: "\u2003Thesis (1)" });
  await expect(dialog.getByRole("button", { name: "Read 1 reference" })).toBeEnabled();
});

test("a long reading says how far it is, can be stopped, and goes on when its window is closed", async ({ page, app }) => {
  zoteroOf(app);
  let stopped = 0;
  const answers: ((value: unknown) => void)[] = [];
  await holdEvents(page);
  await openApp(page, app, "#/library");
  await answerWith(page, (method) => {
    if (method === "library.bringing.stop") {
      stopped++;
      return {};
    }
    return method === "library.zotero.read" ? new Promise((resolve) => answers.push(resolve)) : undefined;
  });
  const dialog = page.getByRole("dialog", { name: "Import from Zotero" });
  await fromZotero(page);
  await dialog.getByRole("button", { name: "Read 2 references" }).click();
  await tellPage(page, "library.bringing", { done: 1, total: 2 });
  await expect(dialog.getByRole("status")).toHaveText("1 of 2 references");
  await dialog.getByRole("button", { name: "Stop" }).click();
  await expect.poll(() => stopped).toBe(1);
  answers.shift()!({ documents: 1, alreadyInInbox: 0, pdfs: 0, withoutPdf: [], notes: 0, left: 1 });
  await expect(page.locator("#imported")).toContainText("You stopped it: 1 was not read.");

  await openApp(page, app, "#/library");
  await fromZotero(page);
  await dialog.getByRole("button", { name: "Read 2 references" }).click();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  answers.shift()!({ documents: 2, alreadyInInbox: 1, pdfs: 0, withoutPdf: [], notes: 0 });
  await page.waitForTimeout(200);
  await expect(page).toHaveURL(/#\/library$/);
});
