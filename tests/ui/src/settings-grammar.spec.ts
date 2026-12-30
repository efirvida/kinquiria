import { layoutPath } from "@kinquiria/workbench-server";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/**
 * M8a and M8b of Phase M: Settings › Writing › Grammar and spelling (settings-latex.html). LTeX+ is fetched from a stand-in release on
 * 127.0.0.1 only after the person says so, verified, unpacked into the application's own folder and kept; Remove deletes it. The
 * language of the manuscripts is one of those LTeX+ checks: the ones of the installed copy, or the ones the release has.
 */

type Status = {
  installed: boolean;
  version?: string;
  path?: string;
  diskBytes?: number;
  keptIn: string;
  release?: { version: string; host: string; bytes: number; programBytes?: number };
};
const status = async (app: LibraryApp) => (await app.call("manuscript.ltex.status", {})) as Status;
const mb = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;
const row = (page: Page) => page.locator('[data-setup="ltex"]');
const language = (page: Page) => page.getByRole("combobox", { name: "Language of the manuscripts" });
const kept = (s: Status) => (existsSync(s.keptIn) ? readdirSync(s.keptIn) : []);
const question = (page: Page) => page.getByRole("dialog", { name: "Download LTeX+?" });
const download = async (page: Page) => {
  await row(page).getByRole("button", { name: /^Download/ }).click();
  await question(page).getByRole("button", { name: "Download", exact: true }).click();
};

async function openPage(page: Page, app: LibraryApp, theme: string): Promise<void> {
  await page.addInitScript((value) => localStorage.setItem("gs-theme", value), theme);
  await openApp(page, app, "#/settings/latex");
  await expect(page.getByRole("heading", { level: 1, name: "Writing" })).toBeVisible();
}

test("the dictionary: a word is added and removed, and the row counts them", async ({ page, app }, info) => {
  await openPage(page, app, info.project.name);
  await expect(page.getByText("Words you add are not marked as errors.")).toBeVisible();
  await page.getByRole("button", { name: "See the words…" }).click();
  const dialog = page.getByRole("dialog", { name: "Your dictionary" });
  const input = dialog.getByRole("textbox", { name: "Add a word" });
  await expect(input).toBeFocused();
  for (const word of ["Basquin", "delamination"]) {
    await input.fill(word);
    await input.press("Enter");
    await expect(dialog.getByRole("list")).toContainText(word);
  }
  await dialog.getByRole("button", { name: "Remove Basquin" }).click();
  await expect(dialog.getByRole("listitem")).toHaveCount(1);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("1 word you added is not marked as an error.")).toBeVisible();
  expect(((await app.call("manuscript.grammar.words", {})) as { words: string[] }).words).toEqual(["delamination"]);
});

test("what was ignored is listed, a sentence and a rule, and is marked again", async ({ page, app }, info) => {
  await app.call("manuscript.grammar.ignoreHere", { here: JSON.stringify({ rule: "THIS_NNS", sentence: "^\\QThis are one.\\E$" }) });
  await app.call("manuscript.grammar.ignoreRule", { rule: "DE_QUE" });
  await openPage(page, app, info.project.name);
  await expect(page.getByText("2 are not marked, in one sentence or in all the project.")).toBeVisible();
  await page.getByRole("button", { name: "See them…" }).click();
  const dialog = page.getByRole("dialog", { name: "What you ignored" });
  await expect(dialog.getByRole("listitem")).toContainText(["In this sentence only · THIS_NNS", "In the whole project"]);
  await dialog.getByRole("button", { name: "Mark again: This are one." }).click();
  await expect(dialog.getByRole("listitem")).toHaveCount(1);
  await dialog.getByRole("button", { name: "Mark again: DE_QUE" }).click();
  await expect(dialog.getByRole("list")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: "See them…" })).toBeDisabled();
});

test.describe("a release that works", () => {
  test.use({ ltex: "good" });

  test("nothing is fetched before Download; then LTeX+ is kept, the language is one it checks, and Remove deletes it", async ({ page, app }, info) => {
    const before = await status(app);
    await openPage(page, app, info.project.name);
    await row(page).getByRole("button", { name: /^Download/ }).click();
    await expect(question(page)).toContainText("127.0.0.1");
    await expect(question(page)).toContainText(`about ${mb(before.release?.bytes as number)}`);
    await question(page).getByRole("button", { name: "Not now" }).click();
    expect(app.ltex?.served()).toBe(0);
    expect(kept(before)).toEqual([]);

    await download(page);
    await expect(row(page)).toHaveAttribute("data-state", "ready");
    await expect(row(page)).toContainText("LTeX+ 19.0.0 · works without the network");
    expect(app.ltex?.served()).toBe(1);
    const after = await status(app);
    expect(after).toMatchObject({ installed: true, version: "19.0.0" });
    expect(kept(after)).toEqual(["ltex-ls-plus-19.0.0"]);

    // With the modules of three languages in its lib/ (as the real release has more), the list is those.
    const lib = join(dirname(after.path as string), "..", "lib");
    for (const module of ["en", "es", "de"]) writeFileSync(join(lib, `language-${module}-6.8.jar`), "");
    await page.reload();
    await expect(language(page)).toHaveValue("en-US");
    await expect(language(page).locator("option", { hasText: "French" })).toHaveCount(0);
    await language(page).selectOption("es");
    await expect(page.getByText("Changed for this project", { exact: true })).toBeVisible();
    expect(JSON.parse(readFileSync(layoutPath(app.fixture.projectDir, "settings"), "utf8")).values["manuscript.language"]).toBe("es");
    await page.reload();
    await expect(language(page)).toHaveValue("es");

    await row(page).getByRole("button", { name: "Remove LTeX+" }).click();
    await expect(row(page)).toHaveAttribute("data-state", "missing");
    expect(existsSync(after.keptIn)).toBe(false);
    // The choice stays, and can still be changed.
    await expect(language(page)).toHaveValue("es");
    await expect(language(page).locator("option", { hasText: "French" })).not.toHaveCount(0);
  });
});

test.describe("a release that is slow", () => {
  test.use({ ltex: "slow" });

  test("the row shows how much came, only in its own row, also after a reload; Cancel leaves nothing", async ({ page, app }, info) => {
    const before = await status(app);
    await openPage(page, app, info.project.name);
    await download(page);
    const bar = row(page).getByRole("progressbar", { name: "Download of LTeX+" });
    await expect(bar).toHaveAttribute("aria-valuenow", "38");
    await expect(page.locator('[data-setup="tectonic"]')).toHaveAttribute("data-state", "missing");
    await page.reload();
    await expect(bar).toBeVisible();
    await row(page).getByRole("button", { name: "Cancel the download of LTeX+" }).click();
    await expect(row(page)).toHaveAttribute("data-state", "missing");
    await expect.poll(() => kept(before)).toEqual([]);
    expect((await status(app)).installed).toBe(false);
  });
});

for (const [ltex, state, title] of [
  ["wrong-hash", "mismatch", "Not installed"],
  ["drop", "failed", "Not downloaded"],
  ["offline", "offline", "No network"],
] as const)
  test.describe(`a release that ends ${state}`, () => {
    test.use({ ltex });

    test("the row says so, nothing stays, and Try again asks again", async ({ page, app }, info) => {
      const before = await status(app);
      await openPage(page, app, info.project.name);
      await download(page);
      await expect(row(page).getByRole("alert")).toHaveText(title);
      await expect(row(page)).toHaveAttribute("data-state", state);
      await expect.poll(() => kept(before)).toEqual([]);
      await row(page).getByRole("button", { name: "Try again" }).click();
      await expect(row(page).getByRole("alert")).toHaveText(title);
      expect((await status(app)).installed).toBe(false);
    });
  });

test.describe("the release cannot be named by a request", () => {
  test("download takes the person's consent and nothing else, and remove while nothing is installed is not an error", async ({ app }) => {
    for (const extra of [{ url: "http://example.com/x" }, { sha256: "0".repeat(64) }, { bytes: 3 }]) {
      const answer = await app.server.handle({ id: "x", method: "manuscript.ltex.download", params: { consent: true, ...extra } });
      expect(answer.ok).toBe(false);
    }
    expect((await app.server.handle({ id: "y", method: "manuscript.ltex.download", params: {} })).ok).toBe(false);
    expect((await app.server.handle({ id: "z", method: "manuscript.ltex.remove", params: {} })).ok).toBe(true);
  });

  test("opening the page and the confirmation reaches no network: no request names a download host", async ({ page, app }, info) => {
    const requests: string[] = [];
    page.on("request", (request) => requests.push(request.url()));
    await openPage(page, app, info.project.name);
    await row(page).getByRole("button", { name: /^Download/ }).click();
    await expect(question(page)).toBeVisible();
    expect(requests.filter((url) => /github|release-assets|ltex/i.test(url) && !url.startsWith(app.origin))).toEqual([]);
    expect(await status(app)).toMatchObject({ installed: false });
  });
});
