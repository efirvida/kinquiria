import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/**
 * M8a of Phase M: Settings > Editor and LaTeX > Grammar and spelling (settings-latex.html, the `g=` states). LTeX+ is fetched from a
 * stand-in release on 127.0.0.1 only after the person confirms, verified, unpacked into the application's own folder and kept; Remove
 * deletes it. M8b: the language select and the "Languages" fact are what the installed LTeX+ can check (the language modules in its
 * `lib/`); an installation that lists none draws them unavailable, with the reason.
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
const section = (page: Page) => page.getByRole("region", { name: "Grammar and spelling" });
const heading = (page: Page, name: string | RegExp) => section(page).getByRole("heading", { level: 3, name });
const kept = (s: Status) => (existsSync(s.keptIn) ? readdirSync(s.keptIn) : []);
const setUp = (page: Page) => section(page).getByRole("button", { name: "Set up LTeX+…" }).click();

async function openPage(page: Page, app: LibraryApp, theme: string): Promise<void> {
  await page.addInitScript((value) => localStorage.setItem("gs-theme", value), theme);
  await openApp(page, app, "#/settings/latex");
  await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
  await expect(page.getByRole("heading", { level: 1, name: "Editor and LaTeX" })).toBeVisible();
}

test.describe("a release that works", () => {
  test.use({ ltex: "good" });

  test("g=none says what a download would be; nothing is fetched until Download LTeX+; then g=installed with measured values; Remove LTeX+ deletes it", async ({ page, app }, info) => {
    const before = await status(app);
    expect(before.installed).toBe(false);
    await openPage(page, app, info.project.name);

    // g=none: the real size, not the sample.
    await expect(heading(page, "LTeX+ is not installed")).toBeVisible();
    await expect(section(page).getByText("Manuscripts are not checked")).toBeVisible();
    await expect(section(page).getByText(`Download about ${mb(before.release?.bytes as number)}`)).toBeVisible();
    expect(app.ltex?.served()).toBe(0);

    // g=confirm: what, from where, how large, where; the heading has the focus.
    await setUp(page);
    const dialog = section(page).getByRole("group", { name: "Download and set up LTeX+?" });
    await expect(heading(page, "Download and set up LTeX+?")).toBeFocused();
    await expect(dialog.getByText("Nothing is downloaded until you confirm.")).toBeVisible();
    const facts = dialog.locator(".facts > div");
    await expect(facts.nth(0)).toContainText("127.0.0.1");
    await expect(facts.nth(1)).toContainText(`about ${mb(before.release?.bytes as number)}`);
    await expect(facts.nth(2).locator("dt")).toHaveText("On disk");
    await expect(facts.nth(3)).toContainText(before.keptIn);
    await expect(dialog.getByText("so you do not have to install Java", { exact: false })).toBeVisible();
    expect(app.ltex?.served()).toBe(0);
    // Cancel returns to g=none; still nothing fetched.
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(heading(page, "LTeX+ is not installed")).toBeFocused();
    expect(app.ltex?.served()).toBe(0);
    expect(kept(before)).toEqual([]);

    // Confirmed: fetched, verified, unpacked, kept; g=installed.
    await setUp(page);
    await page.getByRole("button", { name: "Download LTeX+" }).click();
    await expect(heading(page, "LTeX+ 19.0.0")).toBeVisible();
    expect(app.ltex?.served()).toBe(1);
    const after = await status(app);
    expect(after).toMatchObject({ installed: true, version: "19.0.0" });
    expect(kept(after)).toEqual(["ltex-ls-plus-19.0.0"]);
    await expect(section(page).getByText("Installed, works without the network")).toBeVisible();
    const rows = section(page).locator(".facts > div");
    await expect(rows.nth(0)).toContainText("19.0.0");
    await expect(rows.nth(1)).toContainText(after.keptIn);
    await expect(rows.nth(2)).toContainText(`${mb(after.diskBytes as number)}, with its Java runtime`);
    // The stand-in release holds no language module: the select and the languages are drawn, unavailable, with the reason.
    const language = section(page).getByRole("combobox", { name: "Language of this project’s manuscripts" });
    await expect(language).toBeDisabled();
    await expect(language).toHaveAttribute("title", /Not yet available: this installation of LTeX\+ did not list the languages it checks/);
    await expect(rows.nth(3).locator("dt")).toHaveText("Languages");
    await expect(rows.nth(3).locator("[aria-disabled=true]")).toBeVisible();
    // With the modules of three languages in its lib/ (as the real release has), the select is live with exactly those.
    const lib = join(dirname(after.path as string), "..", "lib");
    for (const module of ["en", "es", "de"]) writeFileSync(join(lib, `language-${module}-6.8.jar`), "");
    await page.reload();
    await expect(heading(page, "LTeX+ 19.0.0")).toBeVisible();
    await expect(language).toBeEnabled();
    await expect(language.locator("option")).toHaveText(["English (US)", "English (UK)", "English (Australia)", "English (Canada)", "English (New Zealand)", "English (South Africa)", "Spanish", "Spanish (Argentina)", "German", "German (Austria)", "German (Switzerland)"]);
    await expect(language).toHaveValue("en-US");
    await expect(rows.nth(3)).toContainText("English, Spanish, German");
    await language.selectOption("es");
    await expect.poll(async () => ((await app.call("settings.get", { scope: "project" })) as { values: Record<string, { value: unknown }> }).values["manuscript.language"]?.value).toBe("es");
    // Saved in this project: the project's own settings file holds it, and a reload shows it.
    expect(JSON.parse(readFileSync(join(app.fixture.projectDir, ".kinquiria", "settings.json"), "utf8")).values["manuscript.language"]).toBe("es");
    await page.reload();
    await expect(language).toHaveValue("es");
    await expect(section(page).getByText(`frees ${mb(after.diskBytes as number)}`, { exact: false })).toBeVisible();
    await page.reload();
    await expect(heading(page, "LTeX+ 19.0.0")).toBeVisible();

    // Remove LTeX+: the tree and the folder it made are gone; the section is g=none again.
    await section(page).getByRole("button", { name: "Remove LTeX+" }).click();
    await expect(heading(page, "LTeX+ is not installed")).toBeFocused();
    expect(existsSync(after.keptIn)).toBe(false);
    expect((await status(app)).installed).toBe(false);
  });
});

test.describe("a release that is slow", () => {
  test.use({ ltex: "slow" });

  test("g=fetching shows the bytes counted; Cancel download stops it, returns to g=none and leaves nothing", async ({ page, app }, info) => {
    const before = await status(app);
    await openPage(page, app, info.project.name);
    await setUp(page);
    await page.getByRole("button", { name: "Download LTeX+" }).click();
    await expect(heading(page, "Downloading LTeX+")).toBeFocused();
    const bar = section(page).getByRole("progressbar", { name: "LTeX+ download" });
    await expect(bar).toHaveAttribute("aria-valuenow", "38");
    await expect(bar).toHaveAttribute("aria-valuetext", new RegExp(`^38 percent, \\d+ of ${mb(before.release?.bytes as number)}$`));
    await expect(section(page).getByText("Downloading from 127.0.0.1 · ", { exact: false })).toContainText("so manuscripts are not checked until then.");
    expect((await status(app)).installed).toBe(false);

    await section(page).getByRole("button", { name: "Cancel download" }).click();
    await expect(heading(page, "LTeX+ is not installed")).toBeVisible();
    await expect.poll(() => kept(before)).toEqual([]);
    expect(app.ltex?.served()).toBe(1);
  });

  test("the two tools do not share a task: a running LTeX+ fetch is not Tectonic's page", async ({ page, app }, info) => {
    await openPage(page, app, info.project.name);
    await setUp(page);
    await page.getByRole("button", { name: "Download LTeX+" }).click();
    await expect(heading(page, "Downloading LTeX+")).toBeVisible();
    // The LaTeX section stays what it was (no environment here: the choices), not a "Downloading Tectonic".
    await expect(page.getByRole("heading", { level: 3, name: "Downloading Tectonic" })).toHaveCount(0);
    await page.reload();
    await expect(heading(page, "Downloading LTeX+")).toBeVisible();
    await section(page).getByRole("button", { name: "Cancel download" }).click();
  });
});

test.describe("a release whose file is not the one pinned", () => {
  test.use({ ltex: "wrong-hash" });

  test("g=failed gives the reason and says nothing was installed; Try again fails the same way; Not now returns", async ({ page, app }, info) => {
    const before = await status(app);
    await openPage(page, app, info.project.name);
    await setUp(page);
    await page.getByRole("button", { name: "Download LTeX+" }).click();
    await expect(heading(page, "LTeX+ could not be downloaded")).toBeFocused();
    await expect(section(page).getByRole("alert")).toContainText("Download failed");
    await expect(section(page).getByText("does not match the checksum", { exact: false })).toBeVisible();
    await expect(section(page).getByText("Nothing was installed, and the part that was downloaded is deleted. Manuscripts are not checked until LTeX+ is installed.")).toBeVisible();
    expect(kept(before)).toEqual([]);
    await section(page).getByRole("button", { name: "Try again" }).click();
    await expect(heading(page, "LTeX+ could not be downloaded")).toBeVisible();
    expect(app.ltex?.served()).toBe(2);
    await section(page).getByRole("button", { name: "Not now" }).click();
    await expect(heading(page, "LTeX+ is not installed")).toBeFocused();
  });
});

test.describe("a release that drops the connection", () => {
  test.use({ ltex: "drop" });

  test("g=failed says where the connection closed, in megabytes", async ({ page, app }, info) => {
    await openPage(page, app, info.project.name);
    await setUp(page);
    await page.getByRole("button", { name: "Download LTeX+" }).click();
    await expect(heading(page, "LTeX+ could not be downloaded")).toBeVisible();
    await expect(section(page).getByText(/The connection to 127\.0\.0\.1 closed after \d+ of \d+ MB\./)).toBeVisible();
  });
});

test.describe("a release nobody answers for", () => {
  test.use({ ltex: "offline" });

  test("g=offline says the host cannot be reached, that writing is not affected, and Try again asks again", async ({ page, app }, info) => {
    const before = await status(app);
    await openPage(page, app, info.project.name);
    await setUp(page);
    await page.getByRole("button", { name: "Download LTeX+" }).click();
    await expect(heading(page, "No network connection")).toBeFocused();
    await expect(section(page).getByRole("status").filter({ hasText: "Offline" })).toBeVisible();
    await expect(section(page).getByText("The application cannot reach 127.0.0.1, so it cannot download LTeX+ now. Nothing was started.")).toBeVisible();
    await expect(section(page).getByText("Writing is not affected: manuscripts open, edit and save as usual.", { exact: false })).toBeVisible();
    expect(kept(before)).toEqual([]);
    await section(page).getByRole("button", { name: "Try again" }).click();
    await expect(heading(page, "No network connection")).toBeVisible();
    await section(page).getByRole("button", { name: "Not now" }).click();
    await expect(heading(page, "LTeX+ is not installed")).toBeVisible();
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
    await setUp(page);
    await expect(heading(page, "Download and set up LTeX+?")).toBeVisible();
    expect(requests.filter((url) => /github|release-assets|ltex/i.test(url) && !url.startsWith(app.origin))).toEqual([]);
    expect(await status(app)).toMatchObject({ installed: false });
  });
});
