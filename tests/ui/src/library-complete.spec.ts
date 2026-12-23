import { expect, type Page } from "@playwright/test";
import { openApp, startLibraryApp, test } from "./library-app.ts";
import { startWithSources } from "./library-parity.ts";

/* Completing references (library.html `#complete`): one dialog asks again for the details and the full texts that are missing. */

const dialog = (page: Page) => page.getByRole("dialog", { name: /^Complete (your libraries|this library)$/ });
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock", exact: true });
async function openComplete(page: Page): Promise<void> {
  await page.getByRole("toolbar", { name: "Library filters" }).getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Complete / }).click();
  await expect(dialog(page)).toBeVisible();
}
const row = (page: Page, title: string) => page.getByRole("grid", { name: /^References in/ }).locator('tr[data-ref^="thesis:"]').filter({ hasText: title });

test("with the network off the dialog counts what is missing, asks nothing and leads to the switch", async ({ page, app }) => {
  await openApp(page, app);
  await openComplete(page);
  await expect(dialog(page).getByRole("checkbox", { name: /^Missing details/ })).toBeChecked();
  await expect(dialog(page).getByRole("checkbox", { name: /^Full texts \d+ references have no PDF/ })).toBeChecked();
  await expect(dialog(page)).toContainText("Lab shared is read-only and is left out.");
  await dialog(page).getByRole("button", { name: "Start" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("The network is off for this project, so nothing was looked up.");
  await expect(dialog(page).getByRole("link", { name: "Library and sources" })).toHaveAttribute("href", /^#\/settings/);
  await dialog(page).getByRole("button", { name: "Close" }).last().click();
  await expect(dialog(page)).toBeHidden();
  // One library, and one that cannot be written.
  const tree = page.getByRole("tree", { name: "Libraries and collections" });
  await tree.getByRole("treeitem", { name: /^Lab shared/ }).click();
  await openComplete(page);
  await expect(dialog(page)).toContainText("Lab shared is read-only: nothing is added to it here.");
  await expect(dialog(page).getByRole("button", { name: "Start" })).toHaveCount(0);
});

test("a pass goes through the references, says what it found, and the library shows it", async ({ page }) => {
  const app = await startWithSources("answer");
  try {
    await openApp(page, app);
    await openComplete(page);
    await dialog(page).getByRole("checkbox", { name: /^Full texts/ }).uncheck();
    await dialog(page).getByRole("button", { name: "Start" }).click();
    await expect(dialog(page)).toContainText("Finished.", { timeout: 25_000 });
    await expect(dialog(page)).toContainText(/\d+ completed/);
    await dialog(page).getByRole("button", { name: "Close" }).last().click();
    expect(((await app.call("library.enrichments.preview", { libraryId: "thesis" })) as { lookable: number }).lookable).toBe(0);
  } finally {
    await app.close();
  }
});

test("one reference is completed by its menu, and says when no source knows it", async ({ page }) => {
  const app = await startWithSources("nothing");
  try {
    await openApp(page, app);
    await row(page, "Adaptive mesh refinement").click();
    await dock(page).getByRole("button", { name: "More for this reference" }).click();
    await page.getByRole("menuitem", { name: /^Complete this reference/ }).click();
    await expect(dock(page)).toContainText("No source knows this reference.");
  } finally {
    await app.close();
  }
});

test("a site's robot check waits for the person; skipping it leaves its references for them to open", async ({ page }) => {
  const app = await startLibraryApp({
    discoverHttp: {
      async get(url) {
        if (url.includes("europepmc")) return { status: 200, headers: {}, body: JSON.stringify({ resultList: { result: [] } }) };
        if (url.includes("doi.org")) return { status: 403, headers: {}, body: "<title>Just a moment...</title>" };
        return { status: 404, headers: {}, body: "" };
      },
      async getBytes() {
        return { status: 404, headers: {}, body: "" };
      },
    },
    browser: {
      http: { get: async () => ({ status: 404, headers: {}, body: "" }) },
      // The window stays open until the person skips the site.
      challenge: (_url, signal) => new Promise((resolve) => signal.addEventListener("abort", () => resolve("skipped"))),
    },
  });
  try {
    await openApp(page, app);
    await openComplete(page);
    await dialog(page).getByRole("checkbox", { name: /^Missing details/ }).uncheck();
    await dialog(page).getByRole("button", { name: "Start" }).click();
    const waiting = dialog(page).getByRole("status").filter({ hasText: "Waiting for you." });
    await expect(waiting).toContainText("doi.org asks if you are a robot.");
    await waiting.getByRole("button", { name: "Skip this site" }).click();
    await expect(dialog(page)).toContainText("Finished.", { timeout: 20_000 });
    await expect(waiting).toHaveCount(0);
    await expect(dialog(page)).toContainText("Open these yourself");
    // The browser cannot open or attach a file: the buttons say so.
    await expect(dialog(page).getByRole("button", { name: "Attach…" }).first()).toHaveAttribute("title", "It needs the desktop app");
  } finally {
    await app.close();
  }
});
