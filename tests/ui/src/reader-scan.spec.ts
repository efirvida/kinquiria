import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";
import { pageText, pdfOf, place } from "./reader-app.ts";

/** A scan has no text until the person asks to read it; after that it is used as that of any other PDF. */
test("reader: the text of a scan is read when the person asks, and then it can be selected, found and noted", async ({ page, app }) => {
  await openApp(page, app, place(app, "papers/creep-1922.pdf", pdfOf([[], [], []])));
  const notice = page.locator("#rd-notice");
  await expect(notice).toContainText("This PDF is a scan");
  await expect(page.getByRole("button", { name: "Find in this document" })).toBeDisabled();

  await notice.getByRole("button", { name: "Read its text…" }).click();
  const dialog = page.getByRole("dialog", { name: "Read the text of this scan" });
  await dialog.getByLabel("Language of the text").selectOption({ label: "Spanish" });
  await expect(dialog).toContainText("The first time, 2.3 MB for Spanish are downloaded from github.com.");
  let go = () => {};
  app.scan.waits = new Promise((resolve) => {
    go = resolve;
  });
  await dialog.getByRole("button", { name: "Read", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(notice).toContainText("Reading its text… 0 of 3 pages");
  go();
  await expect(notice).toContainText("Check its numbers and formulas on the page.");
  await expect(pageText(page, 1)).toContainText("The joints were held for ten days");

  // The words lie over their picture, where they were read.
  const line = pageText(page, 1).getByText("The joints were held for ten days");
  const [sheet, words] = await Promise.all([page.locator(".rd-page").first().boundingBox(), line.boundingBox()]);
  expect(((words?.y ?? 0) - (sheet?.y ?? 0)) / (sheet?.height ?? 1)).toBeCloseTo(120 / 792, 1);
  expect(((words?.x ?? 0) - (sheet?.x ?? 0)) / (sheet?.width ?? 1)).toBeCloseTo(72 / 612, 1);

  await page.getByRole("button", { name: "Find in this document" }).click();
  await page.getByRole("searchbox", { name: "Find in this document" }).fill("steady load");
  await expect(page.getByRole("status").filter({ hasText: "1 of 3" })).toBeVisible();
  await page.getByRole("button", { name: "Close find" }).click();

  // The next time it is open its text is there, and its language is not fetched again.
  await page.reload();
  await expect(pageText(page, 1)).toContainText("The joints were held for ten days", { timeout: 20_000 });
  await notice.getByRole("button", { name: "Read again…" }).click();
  await expect(dialog.getByLabel("Language of the text")).toHaveValue("spa");
  await expect(dialog).not.toContainText("downloaded");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await notice.getByRole("button", { name: "Done" }).click();
  await expect(notice).toBeEmpty();
});

test("reader: a scan that cannot be read says why, and one that is being read can be stopped", async ({ page, app }) => {
  await openApp(page, app, place(app, "papers/creep-1922.pdf", pdfOf([[], []])));
  const notice = page.locator("#rd-notice");
  const read = async (button: string) => {
    await notice.getByRole("button", { name: button }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Read", exact: true }).click();
  };
  app.scan.fails = "the pictures are damaged";
  await read("Read its text…");
  await expect(notice).toContainText("The text could not be read. the pictures are damaged.");
  app.scan.fails = undefined;
  let go = () => {};
  app.scan.waits = new Promise((resolve) => {
    go = resolve;
  });
  await read("Try again…");
  await notice.getByRole("button", { name: "Stop" }).click();
  go();
  await expect(notice).toContainText("This PDF is a scan");
});
