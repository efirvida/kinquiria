import { layoutPath } from "@kinquiria/workbench-server";
import { modelServer } from "../../../packages/workbench-server/src/test-model-server.ts";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { chooseJournal, CURVE, CURVE_PATH, FIGURE_PATH, keepCurve, PHOTO_PATH, photo, put, savedFigure, writeFigure } from "./figure-fixture.ts";
import { choose, more, openFiles } from "./files-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/** A figure of several panels (ADR-0088): what a person does from two pictures of the project to the figure in the manuscript. */

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const step = (page: Page, name: string) => page.getByRole("group", { name: "Steps" }).getByRole("button", { name, exact: true }).click();
const letters = (page: Page) => page.locator(".fp-letter").allTextContents();
const text = (app: LibraryApp, path: string) => readFileSync(join(app.fixture.projectDir, path), "utf8");
const MANUSCRIPT = "\\documentclass{article}\n\\begin{document}\nThe joints failed in fatigue.\n\n\\end{document}\n";

async function add(page: Page, opener: string, file: RegExp): Promise<void> {
  await button(page, opener).click();
  const dialog = page.getByRole("dialog", { name: "Add a picture" });
  await dialog.getByRole("radio", { name: file }).check();
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

test("a figure is composed of two pictures, its letters are changed, it is written and put in the manuscript", async ({ page, app }) => {
  test.setTimeout(180_000);
  put(app, CURVE_PATH, CURVE);
  put(app, PHOTO_PATH, await photo());
  put(app, "kq-generated/figures/R-1.png", await photo());
  put(app, "main.tex", MANUSCRIPT);
  await openApp(page, app, "#/files");
  await more(page, "New");
  await choose(page, "New figure of several panels…");
  const name = page.getByRole("textbox", { name: "New figure in figures/" });
  await expect(name).toHaveValue("figure.kqfigure");
  await name.fill("life");
  await name.press("Enter");
  await expect(page.getByRole("heading", { name: "This figure has no panels yet" })).toBeVisible();

  // What is offered is what a figure takes: not the copy of a picture that a build of the manuscript wrote.
  await button(page, "Add a picture…").click();
  const offered = page.getByRole("dialog", { name: "Add a picture" });
  await expect(offered.getByRole("radio", { name: /fractograph-b2-07\.png/ })).toBeVisible();
  await expect(offered.getByRole("radio", { name: /R-1\.png/ })).toHaveCount(0);
  await offered.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(offered).toHaveCount(0);

  await add(page, "Add a picture…", /sn-curve\.svg/);
  await expect(page.getByRole("group", { name: "Figure of 1 panel" })).toBeVisible();
  await add(page, "Add a panel to row 1", /fractograph-b2-07\.png/);
  await expect(button(page, "Panel b, fractograph-b2-07.png")).toHaveAttribute("aria-pressed", "true");
  expect(await letters(page)).toEqual(["a", "b"]);

  await page.getByLabel("Letters", { exact: true }).selectOption("(a)");
  expect(await letters(page)).toEqual(["(a)", "(b)"]);
  await page.getByLabel("Letter size, pt").fill("12");
  await button(page, "Earlier").click();
  await expect(button(page, "Panel a, fractograph-b2-07.png")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Undo").click();
  await expect(button(page, "Panel a, sn-curve.svg")).toBeVisible();
  await page.getByLabel("Share of the row").fill("2");
  await expect(page.locator(".cd-row").filter({ hasText: "fractograph" })).toContainText("33 %");

  await step(page, "Caption");
  await expect(button(page, "Ask the agent to propose both")).toHaveAttribute("aria-disabled", "true");
  await page.getByLabel("Caption", { exact: true }).fill("Life and fracture of the joints.");
  await page.getByLabel("Alternative text").fill("A curve and a photograph.");
  await button(page, "Next: picture").click();
  await page.getByLabel("Resolution").selectOption("300");
  await button(page, "Make the picture").click();
  await expect(page.getByText("Saved as figures/life.svg and figures/life.png.")).toBeVisible({ timeout: 60_000 });
  const svg = text(app, "figures/life.svg");
  expect(svg).toContain(">(b)</text>");
  expect(svg).toContain("Cycles to failure");
  expect(svg).toContain("<desc>A curve and a photograph.</desc>");
  expect(existsSync(join(app.fixture.projectDir, "figures/life.png"))).toBe(true);

  await button(page, "Put in the manuscript…").click();
  const dialog = page.getByRole("dialog", { name: /figure/i });
  await expect(dialog.getByRole("option", { selected: true }).or(dialog.getByRole("radio", { checked: true }))).toContainText(/Life and fracture of the joints/);
  await dialog.getByRole("button", { name: "Insert", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".view-lines")).toContainText("\\kqfigure[");
  await page.keyboard.press("Control+s");
  await expect.poll(() => text(app, "main.tex"), { timeout: 20_000 }).toMatch(/\\kqfigure\[[^\]]*\]\s*\{R-[0-9a-f]{8}\}/);
  expect(readdirSync(layoutPath(app.fixture.projectDir, "keptOutputs")).filter((one) => one.endsWith(".png"))).toEqual(["life.png"]);
});

test("a picture that changed is said, and the new one is taken; a picture changed by hand is not written over", async ({ page, app }) => {
  test.setTimeout(180_000);
  await writeFigure(app, { dpi: 300 });
  await openApp(page, app, "#/files");
  await openFiles(page, FIGURE_PATH);
  await expect(page.locator(".fp-panel img")).toHaveCount(2);
  put(app, PHOTO_PATH, await photo(1000));
  await expect(page.getByRole("img", { name: "Changed" })).toBeVisible();
  await step(page, "Picture");
  await button(page, "Make the picture").click();
  await expect(page.getByText(/The picture of panel b changed after you put it there/)).toBeVisible();
  await step(page, "Panels");
  await button(page, "Panel b, fractograph-b2-07.png").click();
  await button(page, "Take the new one").click();
  await expect(page.getByRole("img", { name: "Changed" })).toHaveCount(0);
  await step(page, "Picture");
  await button(page, "Make the picture").click();
  await expect(button(page, "Open the picture")).toBeVisible({ timeout: 60_000 });

  writeFileSync(join(app.fixture.projectDir, "figures/life-and-fracture.svg"), "<svg>mine</svg>");
  await step(page, "Caption");
  await page.getByLabel("Alternative text").fill("Two panels.");
  await step(page, "Picture");
  await button(page, "Make the picture").click();
  await expect(page.getByText(/life-and-fracture\.svg was changed by somebody/)).toBeVisible({ timeout: 60_000 });
  expect(text(app, "figures/life-and-fracture.svg")).toBe("<svg>mine</svg>");
  await button(page, "Write it over the changed picture").click();
  await expect(button(page, "Open the picture")).toBeVisible({ timeout: 60_000 });
  expect(text(app, "figures/life-and-fracture.svg")).toContain("Cycles to failure");
});

test("the sizes are measured beside those of the journal, and a figure begins from the menu of an image", async ({ page, app }) => {
  await writeFigure(app, { width: 90 });
  put(app, "main.tex", MANUSCRIPT);
  await chooseJournal(app);
  await openApp(page, app, "#/files");
  await openFiles(page, FIGURE_PATH);
  await step(page, "Sizes");
  await expect(page.getByText(/^Text inside panel a: 3\.8 pt\. At least 7 is asked for\.$/)).toBeVisible();
  await button(page, "Two columns, 190 mm").click();
  await expect(page.getByText(/^Text inside panel a: 8\.2 pt\.$/)).toBeVisible();
  await expect(page.getByText("Panel b: 328 dpi as printed. At least 300 is asked for.")).toBeVisible();
  await expect(page.getByText("The letters inside panel b cannot be measured: they are dots of a picture.")).toBeVisible();
  await expect.poll(() => savedFigure(app).width).toBe(190);

  await openFiles(page, CURVE_PATH);
  await more(page, "More for this file");
  await choose(page, "New figure of several panels…");
  await expect(page.getByRole("tab", { name: /sn-curve-panels\.kqfigure/ })).toHaveAttribute("aria-selected", "true");
  await expect(button(page, "Panel a, sn-curve.svg")).toBeVisible();
});

test.describe("with a model", () => {
  test.use({ agent: undefined });
  test("the agent proposes the words from the runs, and what they do not say is left out", async ({ page, app }) => {
    await writeFigure(app, { caption: "", alt: "" });
    keepCurve(app);
    const server = await modelServer(() => JSON.stringify({ caption: "Life of the joints. (a) Peak stress against cycles for 46 coupons. (b) A crack of 12 mm.", alt: "Two panels side by side." }));
    try {
      await openApp(page, app, "#/files");
      await openFiles(page, FIGURE_PATH);
      await step(page, "Caption");
      await expect(page.getByText("You can write both yourself")).toBeVisible();
      await app.call("providers.connect", { id: "ollama", authMethod: "local", baseUrl: server.baseUrl });
      await app.call("routing.set", { scope: "user", kind: "conversation", model: { provider: "ollama", id: "see", family: "see" } });
      await expect(button(page, "Ask the agent to propose both")).not.toHaveAttribute("aria-disabled", "true");
      await button(page, "Ask the agent to propose both").click();
      const card = page.getByRole("region", { name: "What the agent proposes" });
      await expect(card).toContainText("Life of the joints. (a) Peak stress against cycles for 46 coupons.", { timeout: 20_000 });
      await expect(card).toContainText("1 sentence was left out");
      expect(server.asked[0]!.text).toContain("ax.scatter(cycles, peak_stress)");
      await expect(page.getByLabel("Alternative text")).toHaveValue("");
      await card.getByRole("button", { name: "Use it" }).click();
      await expect(page.getByLabel("Alternative text")).toHaveValue("Two panels side by side.");
      await expect(card).toHaveCount(0);
    } finally {
      await server.close();
    }
  });
});
