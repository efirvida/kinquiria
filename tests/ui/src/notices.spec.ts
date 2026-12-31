import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { answerWith, holdEvents, tellPage } from "./answer.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { launchStartup, startupPage } from "./startup-electron.ts";

/**
 * What Settings › Notifications says is what happens (`shell/Toasts.tsx`): a message in the window, on the desktop, a sound, or
 * nothing in quiet hours. The work that ends is a real download, from a stand-in release that waits until the test lets it go on.
 */
// 2026-12-18 is a Friday.
const NOON = new Date("2026-12-18T12:00:00");
const NIGHT = new Date("2026-12-18T23:00:00");
const message = (page: Page) => page.locator(".toast");
const bell = (page: Page) => page.getByRole("button", { name: /^For you/ });

/** Opens the project and starts the download, seen by the page as running. */
async function working(page: Page, app: LibraryApp, at: Date) {
  await page.clock.install({ time: at });
  await openApp(page, app);
  await expect(bell(page)).toBeVisible();
  // What ends before the window knows what there was when the project was opened is no news.
  await page.waitForLoadState("networkidle");
  await app.call("manuscript.ltex.download", { consent: true });
  await expect(page.getByRole("contentinfo", { name: "Status bar" })).toContainText("1 running");
}

test.describe("a download that ends", () => {
  test.use({ ltex: "slow" });

  test("says so in the window, and the message closes by itself", async ({ page, app }) => {
    await working(page, app, NOON);
    await expect(message(page)).toHaveCount(0);
    app.ltex?.release();
    await expect(message(page)).toHaveAttribute("role", "status");
    await expect(message(page)).toContainText("Installing LTeX+");
    await expect(message(page)).toContainText("Done");
    const { violations } = await new AxeBuilder({ page }).include(".toasts").analyze();
    expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
    // It stays about 8 s; the page's clock also ran while it was looked at.
    await page.clock.fastForward(9_000);
    await expect(message(page)).toHaveCount(0);
  });

  test("who is looking at the page of the work is not told that it ended; For you keeps it", async ({ page, app }) => {
    await working(page, app, NOON);
    await page.evaluate(() => {
      window.location.hash = "#/settings/latex";
    });
    app.ltex?.release();
    await expect(page.getByRole("contentinfo", { name: "Status bar" })).not.toContainText("running");
    await bell(page).click();
    await expect(page.getByRole("dialog", { name: "For you" })).toContainText("Installing LTeX+");
    await expect(message(page)).toHaveCount(0);
  });

  test("what had ended when the project was opened is no news, however late the rest of it is known", async ({ page, app }) => {
    const title = "What does the literature say of adhesives?";
    let known = false;
    const session = { id: "session-1", kind: "research", title, state: "idle", createdAt: "2026-12-17T10:00:00.000Z" };
    await answerWith(page, (method) => {
      if (method === "work.ended") return { ended: [{ key: "session session-1", kind: "session", id: "session-1", at: NOON.getTime(), failed: false }], began: {} };
      if (method === "agent.status") return ({ available: known, setUp: known });
      if (method === "agent.sessions") return { sessions: [session] };
      return undefined;
    });
    await holdEvents(page);
    await openApp(page, app);
    await expect(bell(page)).toBeVisible();
    await page.waitForLoadState("networkidle");
    known = true;
    await tellPage(page, "providers.changed", {});
    await bell(page).click();
    await expect(page.getByRole("dialog", { name: "For you" })).toContainText(title);
    await expect(message(page)).toHaveCount(0);
  });

  test("a failure is an alert, stays until it is dismissed, and stays in For you", async ({ page, app }) => {
    await working(page, app, NOON);
    await app.ltex?.close();
    await expect(page.getByRole("alert")).toContainText("Installing LTeX+");
    await page.clock.fastForward(60_000);
    await expect(message(page)).toHaveCount(1);
    await page.getByRole("button", { name: "Dismiss toast" }).click();
    await expect(message(page)).toHaveCount(0);
    await bell(page).click();
    await expect(page.getByRole("dialog", { name: "For you" })).toContainText("Installing LTeX+");
  });

  test("what ended is still in For you when the window is opened again, as read and with no message", async ({ page, app }) => {
    await working(page, app, NOON);
    // The time of what runs is the server's: a window that is loaded again shows it too.
    await page.reload();
    await expect(page.getByRole("contentinfo", { name: "Status bar" })).toContainText("1 running");
    app.ltex?.release();
    await expect(message(page)).toContainText("Done");
    const row = page.getByRole("dialog", { name: "For you" }).getByRole("listitem").filter({ hasText: "Installing LTeX+" });
    await bell(page).click();
    await expect(row).toHaveClass(/item-bar/);
    await expect(row).not.toHaveClass(/is-read/);
    await page.reload();
    await bell(page).click();
    await expect(row).toContainText("Done");
    await expect(row).toHaveClass(/is-read/);
    await expect(message(page)).toHaveCount(0);
  });

  test("a message never takes the keyboard from where the person writes", async ({ page, app }) => {
    await working(page, app, NOON);
    await page.keyboard.press("Control+k");
    const box = page.getByRole("combobox").first();
    await expect(box).toBeFocused();
    await page.keyboard.type("fati");
    app.ltex?.release();
    await expect(message(page)).toContainText("Done");
    await page.keyboard.type("gue");
    await expect(box).toBeFocused();
    await expect(box).toHaveValue("fatigue");
    // Closing it by its own time leaves the keyboard there too.
    await page.clock.fastForward(9_000);
    await expect(message(page)).toHaveCount(0);
    await expect(box).toBeFocused();
  });

  test("Open leads to where it was asked for, and closes the message", async ({ page, app }) => {
    await working(page, app, NOON);
    app.ltex?.release();
    await message(page).getByRole("link", { name: "Open" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Writing" })).toBeVisible();
    await expect(message(page)).toHaveCount(0);
  });

  test("in quiet hours, or when its kind is only listed, there is no message and For you has it", async ({ page, app }) => {
    await app.call("settings.set", { scope: "user", key: "notifications.quietHours", value: { enabled: true, start: "22:00", end: "07:00", days: [1, 2, 3, 4, 5] } });
    await working(page, app, NIGHT);
    app.ltex?.release();
    await expect(page.getByRole("contentinfo", { name: "Status bar" })).not.toContainText("running");
    await bell(page).click();
    await expect(page.getByRole("dialog", { name: "For you" })).toContainText("Installing LTeX+");
    await expect(message(page)).toHaveCount(0);
  });

  test("a kind set to Only in For you shows no message", async ({ page, app }) => {
    await app.call("settings.set", { scope: "project", key: "notifications.app_done.toast", value: false });
    await working(page, app, NOON);
    app.ltex?.release();
    await expect(page.getByRole("contentinfo", { name: "Status bar" })).not.toContainText("running");
    await bell(page).click();
    await expect(page.getByRole("dialog", { name: "For you" })).toContainText("Installing LTeX+");
    await expect(message(page)).toHaveCount(0);
  });
});

test.describe("a message while the person writes to the agent", () => {
  test.use({ ltex: "slow", agent: { version: 1, steps: [{ action: "prompt", text: "*" }, { action: "event", event: { type: "turn_start" } }, { action: "event", event: { type: "text", text: "An answer." } }, { action: "event", event: { type: "turn_end" } }] } });

  test("is above the box, not over its Send", async ({ page, app }, info) => {
    await working(page, app, NOON);
    await page.evaluate(() => { location.hash = "#/agent"; });
    const box = page.locator(".composer-box");
    await box.getByRole("textbox").fill("A question");
    await box.getByRole("textbox").press("Enter");
    await expect(page.getByText("An answer.")).toBeVisible();
    await app.ltex?.close();
    await expect(message(page).first()).toBeVisible();
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `toast-${info.project.name}.png`) });
    // All of them: a slow machine can have told another end by now.
    const [toast, writing] = [await page.locator(".toasts").boundingBox(), await box.boundingBox()];
    expect(writing!.y).toBeGreaterThan(600);
    expect(toast!.y + toast!.height).toBeLessThanOrEqual(writing!.y);
  });
});

test("the desktop application sends a message of the system, with its sound, as Settings › Notifications says", { tag: "@real" }, async ({}, info) => {
  test.skip(info.project.name === "dark", "one launch is enough; the message is the system's own");
  const dir = await mkdtemp(join(tmpdir(), "wb-notices-"));
  const app = await launchStartup(dir, join(dir, "global", "libraries.json"));
  try {
    const page = await startupPage(app, info.project.name);
    await expect(page.getByRole("main", { name: "Welcome", exact: true })).toBeVisible({ timeout: 30_000 });
    // The system would show it; here what it was asked is written down instead.
    await app.evaluate(({ Notification }) => {
      const sent: { title: string; silent: boolean }[] = [];
      (globalThis as unknown as { sent: typeof sent }).sent = sent;
      Notification.isSupported = () => true;
      Notification.prototype.show = function (this: Electron.Notification) {
        sent.push({ title: this.title, silent: this.silent });
      };
    });
    const sent = () => app.evaluate(() => (globalThis as unknown as { sent: object[] }).sent);
    await page.evaluate(() => { location.hash = "#/settings/notifications/test"; });
    await page.getByRole("combobox", { name: "Kind to try" }).selectOption({ label: "Something failed" });
    await page.getByRole("button", { name: "Send a test" }).click();
    await expect(page.getByText("Sent. If you did not see it, look at your system’s settings.")).toBeVisible();
    expect(await sent()).toEqual([{ title: "Something failed", silent: true }]);
    await page.evaluate(() => { location.hash = "#/settings/notifications/channels"; });
    const sound = page.getByRole("switch", { name: "Something failed: sound" });
    await sound.click();
    await expect(sound).toBeChecked();
    await page.getByRole("combobox", { name: "Kind to try" }).selectOption({ label: "Something failed" });
    await page.getByRole("button", { name: "Send a test" }).click();
    await expect.poll(sent).toHaveLength(2);
    expect((await sent())[1]).toEqual({ title: "Something failed", silent: false });
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

/** A work of a .bib file, that waits in Documents to review. */
async function brings(app: LibraryApp, name: string) {
  await writeFile(join(app.fixture.projectDir, `${name}.bib`), `@article{${name}, title={The work ${name}}, year={2024}}\n`);
  await app.call("library.importFile", { path: `${name}.bib`, libraryId: "thesis" });
}

test("documents to review are told, and the message closes by itself", async ({ page, app }) => {
  await page.clock.install({ time: NOON });
  await openApp(page, app);
  await expect(bell(page)).toBeVisible();
  await brings(app, "one");
  await expect(message(page)).toContainText("1 document to review");
  await page.clock.fastForward(9_000);
  await expect(message(page)).toHaveCount(0);
  await bell(page).click();
  await expect(page.getByRole("dialog", { name: "For you" })).toContainText("1 document to review");
});

test("the message of documents to review goes when their page is opened, and is not shown there", async ({ page, app }) => {
  await openApp(page, app, "#/library/keywords");
  await expect(bell(page)).toBeVisible();
  await brings(app, "one");
  await expect(message(page)).toContainText("1 document to review");
  await page.evaluate(() => { location.hash = "#/library/imports"; });
  await expect(page.getByRole("heading", { level: 1, name: "Documents to review" })).toBeVisible();
  await expect(message(page)).toHaveCount(0);
});
