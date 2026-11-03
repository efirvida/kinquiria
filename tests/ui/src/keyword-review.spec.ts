import { importBibliography } from "./bibliography-seed.ts";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { inferKeywordsInLibrary } from "../../../packages/harness/dist/index.js";
import { root } from "./fixtures.ts";
import { libraryDir, seedReviewQueueParity } from "./keyword-parity.ts";
import { openApp, test } from "./library-app.ts";
import { guardNetwork } from "./network.ts";
import { startServer } from "./server.ts";

const output = join(root, ".playwright-mcp/impl/keyword-review");

test("Review queue inferred keywords and the agent's refusal, app beside the mockup in both themes", async ({ page, app, browser }, info) => {
  const server = await startServer();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", colorScheme: info.project.name === "dark" ? "dark" : "light" });
  await guardNetwork(context, server.origin, []);
  const mockup = await context.newPage();
  try {
    await mkdir(output, { recursive: true });
    await seedReviewQueueParity(app);
    const entry = (key: string, title: string, abstract: string) => `@article{${key},\n  title={${title}},\n  author={Okonkwo, A.},\n  year={2019},\n  doi={10.5555/${key}},\n  abstract={${abstract}}\n}`;
    await writeFile(join(app.fixture.projectDir, "inferred-seed.bib"), [
      entry("inf-1", "Stiffness degradation of adhesive joints", "We propose a stiffness-degradation model in which the joint compliance grows with every cycle."),
      entry("inf-2", "Block loading of bonded joints", "The order of the load blocks changes the life of the joint."),
      `@article{pair-1,\n  title={Spectrum loading of bonded joints},\n  author={Okonkwo, A.},\n  year={2018},\n  doi={10.5555/pair-1},\n  keywords={spectrum loading, variable amplitude loading}\n}`,
    ].join("\n\n"));
    await importBibliography(app, "inferred-seed.bib", "thesis");
    const { rows } = (await app.call("library.sources", { limit: 50 })) as { rows: { title: string; qualifiedRef: string }[] };
    const ref = (title: string) => rows.find((row) => row.title === title)?.qualifiedRef ?? "";
    await inferKeywordsInLibrary({ workspace: app.fixture.projectDir, libraryRoot: libraryDir(app), items: [
      { ref: ref("Stiffness degradation of adhesive joints"), keywords: [{ label: "stiffness degradation", field: "abstract", quote: "We propose a stiffness-degradation model in which the joint compliance grows" }] },
      { ref: ref("Block loading of bonded joints"), keywords: [{ label: "load sequence effects", field: "abstract", quote: "The order of the load blocks changes the life of the joint" }] },
    ] }, { model: "claude-haiku-5-5" });

    await mockup.goto(`${server.origin}/mockups/keyword-review.html?theme=${info.project.name}`, { waitUntil: "networkidle" });
    await openApp(page, app, "#/library/review-queue");
    const main = page.getByRole("main", { name: "Review queue", exact: true });
    await expect(main.getByRole("heading", { level: 2, name: "Inferred keywords" })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const inferred = (current: typeof page) => current.getByRole("heading", { level: 2, name: "Inferred keywords" });
    for (const current of [page, mockup]) await inferred(current).scrollIntoViewIfNeeded();
    await page.getByRole("main").locator(".rq-list").evaluate((list) => { list.scrollTop = list.scrollHeight; });
    await mockup.getByRole("main").locator(".rq-list").evaluate((list) => { list.scrollTop = list.scrollHeight; });
    await page.screenshot({ path: join(output, `inferred-app-${info.project.name}.png`) });
    await mockup.screenshot({ path: join(output, `inferred-mockup-${info.project.name}.png`) });

    // No model is connected: Ask the agent says so.
    await page.getByRole("complementary", { name: "Dock", exact: true }).getByRole("button", { name: /Ask the agent/ }).click();
    await expect(main.getByRole("alert").filter({ hasText: "Settings › Models" })).toBeVisible();
    await page.getByRole("main").locator(".rq-list").evaluate((list) => { list.scrollTop = 0; });
    // Accept… on a pair opens the shared preferred term editor; saving shows how it was accepted.
    const shot = async (name: string) => {
      await page.screenshot({ path: join(output, `${name}-app-${info.project.name}.png`) });
      await mockup.screenshot({ path: join(output, `${name}-mockup-${info.project.name}.png`) });
    };
    await page.getByRole("button", { name: "Accept…" }).first().click();
    await mockup.getByRole("main").getByRole("button", { name: "Accept…" }).first().click();
    await expect(page.getByRole("dialog", { name: "Accept as a preferred term" })).toBeVisible();
    await shot("accept-dialog");
    await page.getByRole("dialog").getByRole("button", { name: "Accept", exact: true }).click();
    await mockup.getByRole("dialog").getByRole("button", { name: "Accept", exact: true }).click();
    await expect(page.getByText(/Accepted as/).first()).toBeVisible();
    await shot("accepted");
    await page.screenshot({ path: join(output, `ask-refused-app-${info.project.name}.png`) });
  } finally {
    await context.close();
    await server.close();
  }
});
