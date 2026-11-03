import { importBibliography } from "./bibliography-seed.ts";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { inferKeywordsInLibrary } from "../../../packages/harness/dist/index.js";
import { libraryDir, seedProposalGroups } from "./keyword-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";

const regions = (page: Page) => ({
  main: page.getByRole("main", { name: "Review queue", exact: true }),
  dock: page.getByRole("complementary", { name: "Dock", exact: true }),
});
const article = (page: Page, text: string) => regions(page).main.getByRole("article").filter({ hasText: text });

const QUOTE = "joint compliance grows with every load cycle";

/** Two sources without keywords; a model's grounded keyword for each, written the way the agent's tool writes it. */
async function seedInferred(app: LibraryApp): Promise<void> {
  const entry = (key: string, title: string, abstract: string) =>
    `@article{${key},\n  title={${title}},\n  author={Researcher, Example},\n  year={2019},\n  doi={10.5555/${key}},\n  abstract={${abstract}}\n}`;
  await writeFile(
    join(app.fixture.projectDir, "inferred-seed.bib"),
    [entry("inf-1", "Stiffness of bonded joints", `We show that ${QUOTE}.`), entry("inf-2", "Load sequence effects", "The order of the blocks changes the life of the joint.")].join("\n\n"),
  );
  await importBibliography(app, "inferred-seed.bib", "thesis");
  const { rows } = (await app.call("library.sources", { includeKeywords: true, limit: 50 })) as { rows: { title: string; qualifiedRef: string }[] };
  const ref = (title: string) => rows.find((row) => row.title === title)?.qualifiedRef ?? "";
  await inferKeywordsInLibrary(
    {
      workspace: app.fixture.projectDir,
      libraryRoot: libraryDir(app),
      items: [
        { ref: ref("Stiffness of bonded joints"), keywords: [{ label: "Stiffness degradation", field: "abstract", quote: QUOTE }] },
        { ref: ref("Load sequence effects"), keywords: [{ label: "Load sequence effects", field: "abstract", quote: "The order of the blocks" }] },
      ],
    },
    { model: "claude-haiku-5-5" },
  );
}

test("Inferred keywords show the model and the words that ground them; Accept writes the keyword, marked inferred", async ({ page, app }) => {
  await seedInferred(app);
  await openApp(page, app, "#/library/review-queue");
  const { main } = regions(page);
  const filters = main.getByRole("toolbar", { name: "Queue filters", exact: true });
  await expect(filters.getByRole("button", { name: /^Inferred keywords/ })).toContainText("2");
  await filters.getByRole("button", { name: /^Inferred keywords/ }).click();
  await expect(main.getByRole("heading", { level: 2 })).toHaveText(["Inferred keywords"]);
  await expect(main.getByRole("article")).toHaveCount(2);
  const row = article(page, "Stiffness degradation");
  await expect(row).toContainText("Add Stiffness degradation to Researcher 2019");
  await expect(row).toContainText("agent · claude-haiku-5-5");
  await expect(row).toContainText("checked against: abstract");
  await expect(row).toContainText("addressed");
  await expect(row.locator("q")).toHaveText(QUOTE);

  await row.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(row).toHaveCount(0);
  await expect(main.getByRole("article")).toHaveCount(1);
  const { keywords } = (await app.call("keywords.provenance", {})) as { keywords: { normalForm: string; inferred: number }[] };
  expect(keywords.find((keyword) => keyword.normalForm === "stiffness degradation")?.inferred).toBe(1);
});

test("Rejecting an inferred keyword keeps it in history and writes nothing", async ({ page, app }) => {
  await seedInferred(app);
  await openApp(page, app, "#/library/review-queue");
  const { main } = regions(page);
  await main.getByRole("toolbar", { name: "Queue filters", exact: true }).getByRole("button", { name: /^Inferred keywords/ }).click();
  await article(page, "Load sequence effects").getByRole("button", { name: "Reject", exact: true }).click();
  await expect(main.getByRole("article")).toHaveCount(1);
  const rejected = (await app.call("keywords.infer.list", { state: "rejected" })) as { proposals: { normalForm: string; decidedBy?: string }[] };
  expect(rejected.proposals.map((p) => p.normalForm)).toEqual(["load sequence effect"]);
  expect(rejected.proposals[0]?.decidedBy).toMatch(/^human:/);
  const { keywords } = (await app.call("keywords.provenance", {})) as { keywords: { normalForm: string }[] };
  expect(keywords.some((keyword) => keyword.normalForm === "load sequence effect")).toBe(false);
});

test("Ask the agent with no model connected says so and names Settings › Models", async ({ page, app }) => {
  await seedProposalGroups(app);
  await openApp(page, app, "#/library/review-queue");
  const { main, dock } = regions(page);
  await dock.getByRole("button", { name: /Ask the agent/ }).click();
  await expect(main.getByRole("alert").filter({ hasText: "Settings › Models" })).toBeVisible();
  await expect(main.getByRole("alert")).toContainText("No agent is connected");
  // Nothing was proposed or decided.
  expect(await app.call("vocabulary.concepts.list", {})).toMatchObject({ concepts: [] });
});

test("Accept… on a pair opens the shared preferred term editor, prefilled; an inferred keyword is accepted directly", async ({ page, app }) => {
  await seedProposalGroups(app);
  await openApp(page, app, "#/library/review-queue");
  const { main } = regions(page);
  await article(page, "FEM").getByRole("button", { name: "Accept…", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Accept as a preferred term", exact: true });
  await expect(editor.getByRole("textbox", { name: "Preferred term", exact: true })).toHaveValue("FEM");
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(await app.call("vocabulary.concepts.list", {})).toMatchObject({ concepts: [] });
  await expect(main.getByRole("article")).toHaveCount(3); // two pairs + the "No theme proposals" note keyword-review.html draws as an article
});
