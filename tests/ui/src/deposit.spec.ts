import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

const TABLE = "term,estimate\nb,-0.088\n";
/** An analysis with the table it made, and data that nobody else should see. */
async function seed(projectDir: string): Promise<void> {
  const put = async (path: string, text: string) => {
    await mkdir(join(projectDir, path, ".."), { recursive: true });
    await writeFile(join(projectDir, path), text);
  };
  await put("fit.py", "print(1)\n");
  await put("data/people.csv", "name,mail\nAna,ana@example.org\n");
  await put("paper.tex", "\\documentclass{article}\n\\begin{document}\nHello.\n\n\\bibliography{x}\n\\end{document}\n");
  await put(".kinquiria/kept-outputs/files/fit.csv", TABLE);
  await put(".kinquiria/kept-outputs/fit.csv.artifact.json", JSON.stringify({
    schemaVersion: 1, name: "Coefficients", file: "fit.csv", kind: "table", mime: "text/csv", bytes: TABLE.length,
    hash: `sha256:${createHash("sha256").update(TABLE).digest("hex")}`, createdAt: "2026-12-14T10:00:00.000Z", source: { script: "fit.py", run: 1, output: 0 },
  }));
}

test("the package is made from the project, with who did what, and its statement goes in the manuscript", async ({ app, page }) => {
  const { projectDir } = app.fixture;
  await seed(projectDir);
  await openApp(page, app);
  await page.getByRole("link", { name: "Analysis", exact: true }).click();
  await page.getByRole("complementary", { name: "Analysis side panel" }).getByRole("link", { name: "Package to deposit" }).click();
  const main = page.getByRole("main", { name: "Package to deposit" });
  const lacks = main.getByRole("region", { name: "Before you deposit it" });
  await expect(lacks).toContainText("It has no description.");
  // What is missing leads to where it is put.
  await lacks.getByRole("listitem").filter({ hasText: "It has no description." }).getByRole("button", { name: "Write it" }).click();
  await expect(main.getByRole("textbox", { name: "Description" })).toBeFocused();
  await lacks.getByRole("button", { name: "Say who" }).click();
  await expect(main.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
  await main.getByRole("button", { name: "Remove", exact: true }).click();

  // What has e-mail addresses waits for the person, who is told when they put it in.
  await main.getByRole("button", { name: "Files: Data" }).click();
  const people = main.getByRole("checkbox", { name: "data/people.csv" });
  await expect(people).not.toBeChecked();
  await people.check();
  await expect(lacks).toContainText("data/people.csv has e-mail addresses.");
  await main.getByRole("button", { name: "Files: Data" }).click();
  await expect(people).toHaveCount(0);
  await lacks.getByRole("button", { name: "See it: data/people.csv" }).click();
  await expect(people).toBeFocused();
  await people.uncheck();
  await expect(lacks).not.toContainText("data/people.csv");

  await main.getByRole("textbox", { name: "Description" }).fill("Tests of joints.");
  await main.getByRole("combobox", { name: "Licence of the data" }).selectOption({ label: "CC BY 4.0: others may use them if they cite you" });
  await main.getByRole("combobox", { name: "Licence of the code" }).selectOption("MIT");
  await expect(lacks).not.toContainText("description");
  await expect(lacks).not.toContainText("licence");

  const who = main.getByRole("region", { name: "Who did what" });
  await who.getByRole("button", { name: "Add somebody" }).click();
  await expect(who.getByRole("textbox", { name: "Name" })).toBeFocused();
  await who.getByRole("textbox", { name: "Name" }).fill("Ana Marín");
  await who.getByRole("textbox", { name: "ORCID, if they have one" }).fill("0000-0002-1825-0098");
  await who.getByRole("checkbox", { name: "Software" }).check();
  await who.getByRole("button", { name: "Done" }).click();
  await expect(who.getByRole("alert")).toContainText("This is not an ORCID.");
  // The address of their page is their ORCID too.
  await who.getByRole("textbox", { name: "ORCID, if they have one" }).fill("https://orcid.org/0000-0002-1825-0097");
  await who.getByRole("button", { name: "Done" }).click();
  await expect(who).toContainText("Ana Marín 0000-0002-1825-0097");

  // Somebody who is still being written goes in too, and is not lost.
  await who.getByRole("button", { name: "Add somebody" }).click();
  await who.getByRole("textbox", { name: "Name" }).fill("Luis Peña");
  await who.getByRole("textbox", { name: "ORCID, if they have one" }).fill("1");
  await main.getByRole("button", { name: "Make the package" }).click();
  await expect(who.getByRole("alert")).toContainText("This is not an ORCID.");
  await who.getByRole("textbox", { name: "ORCID, if they have one" }).fill("");
  await main.getByRole("button", { name: "Make the package" }).click();
  await expect(who).toContainText("Luis Peña");
  await expect(who.getByRole("textbox")).toHaveCount(0);
  await expect(main.getByText(/^Made .*: \d+ files/)).toBeVisible();
  const folder = join(projectDir, ".kinquiria/deposit", (await main.getByRole("textbox", { name: "Title" }).inputValue()).toLowerCase().replaceAll(" ", "-"));
  expect(existsSync(`${folder}.zip`)).toBe(true);
  expect(existsSync(join(folder, "data/people.csv"))).toBe(false);
  expect(await readFile(join(folder, "README.md"), "utf8")).toContain("Tests of joints.");
  expect(await readFile(join(folder, "ro-crate-metadata.json"), "utf8")).toContain("Luis Peña");
  const crate = JSON.parse(await readFile(join(folder, "ro-crate-metadata.json"), "utf8")) as { "@graph": { "@type": unknown; result?: unknown }[] };
  expect(crate["@graph"].find((one) => one["@type"] === "CreateAction")?.result).toEqual({ "@id": "results/fit.csv" });

  // The place comes after, and the package is the same.
  const says = main.getByRole("region", { name: "What the manuscript says" });
  await says.getByRole("textbox", { name: "Where they are" }).fill("https://doi.org/10.5281/zenodo.1");
  await expect(says).toContainText("openly available at https://doi.org/10.5281/zenodo.1.");
  await expect(main.getByText("Something of it has changed since.")).toHaveCount(0);
  await says.getByRole("button", { name: "Put in the manuscript: Data availability" }).click();
  await expect(says.getByRole("status")).toContainText(/Suggested in .*\.tex/);
  await says.getByRole("link", { name: "Open it" }).click();
  await expect(page).toHaveURL(/#\/files/);
  await expect(page.getByText("Data availability").first()).toBeVisible();

  // What was typed is there again.
  await page.goto(`${page.url().split("#")[0]}#/deposit`);
  await expect(main.getByRole("textbox", { name: "Description" })).toHaveValue("Tests of joints.");
});
