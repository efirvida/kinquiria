import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { recordRun } from "../../../packages/harness/dist/index.js";
import { openFiles } from "./files-parity.ts";
import { openApp, test } from "./library-app.ts";
import { askFor } from "./manuscript-parity.ts";

/** The methods from the records, from the menu of the manuscript to the text once the suggestion is accepted. */
test("the methods are read, a part is left out, and what stays is a suggestion the person accepts", async ({ page, app }) => {
  const paper = join(app.fixture.projectDir, "manuscript/main.tex");
  recordRun(app.fixture.projectDir, {
    ts: "2026-12-03T12:00:00.000Z",
    origin: "person",
    queries: [{ query: "bonded joints & fatigue", providers: ["openalex"], coverage: [{ provider: "openalex", status: "ok", returned: 86, total: 86 }], works: [] }],
  });
  await openApp(page, app, "#/files");
  await openFiles(page, "manuscript/main.tex");
  const dialog = await askFor(page, "Methods from the records…");
  await expect(dialog).toContainText("It goes at the end of the section “Methods”, as a suggestion.");
  const part = dialog.getByRole("checkbox", { name: "Literature search" });
  await expect(dialog.getByRole("listitem").first()).toHaveText(/^bonded joints & fatigue: OpenAlex \(86 of 86\), /);
  // With no part there is nothing to suggest.
  for (const one of await dialog.getByRole("checkbox").all()) await one.uncheck();
  await expect(dialog.getByRole("button", { name: "Suggest it in the text" })).toBeDisabled();
  await part.check();
  await dialog.getByRole("button", { name: "Suggest it in the text" }).click();
  await expect(dialog).toBeHidden();
  expect(readFileSync(paper, "utf8")).not.toContain("Literature search");
  const card = page.getByRole("complementary", { name: "Dock" }).getByText("Literature search").first();
  await expect(card).toBeVisible();
  await page.getByRole("complementary", { name: "Dock" }).getByRole("button", { name: "Accept" }).first().click();
  await expect.poll(() => readFileSync(paper, "utf8")).toContain("\\subsection{Literature search}\n\nThe literature was searched on");
  expect(readFileSync(paper, "utf8")).toContain("bonded joints \\& fatigue: OpenAlex");
});

test("with nothing recorded it says so, and without a section of methods it says that it makes one", async ({ page, app }) => {
  const paper = join(app.fixture.projectDir, "manuscript/main.tex");
  writeFileSync(paper, "\\documentclass{article}\n\\begin{document}\nText.\n\\end{document}\n");
  await openApp(page, app, "#/files");
  await openFiles(page, "manuscript/main.tex");
  const none = await askFor(page, "Methods from the records…");
  await expect(none).toContainText("Nothing for a section of methods is recorded yet");
  await none.getByRole("button", { name: "Close", exact: true }).last().click();
  recordRun(app.fixture.projectDir, {
    ts: "2026-12-03T12:00:00.000Z",
    origin: "person",
    queries: [{ query: "joints", providers: ["openalex"], coverage: [{ provider: "openalex", status: "ok", returned: 1, total: 1 }], works: [] }],
  });
  await expect(await askFor(page, "Methods from the records…")).toContainText("The suggestion makes one, before the references.");
});
