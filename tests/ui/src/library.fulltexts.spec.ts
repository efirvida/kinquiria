import { expect } from "@playwright/test";
import { openApp, startLibraryApp, test } from "./library-app.ts";

/**
 * Get full texts and the reference's Full text block (docs/design/mockups/library.html,
 * #get-full-texts and the Full text section). The test server has no network grant, so a pass
 * fails and says why; Electron-only actions are drawn disabled with their reason.
 */
test("Get full texts counts what has no full text and, offline, says why nothing was looked up", async ({
  page,
  app,
}) => {
  await openApp(page, app);
  const opener = page.getByRole("button", { name: "Get full texts…" });
  await opener.click();
  const dialog = page.getByRole("dialog", { name: /^Get full texts for / });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("references have no full text");
  await expect(dialog).toContainText("can be looked up by DOI or arXiv id");
  await expect(dialog.getByRole("progressbar", { name: "Getting full texts" })).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText("cannot reach the network");
  await expect(dialog.getByText("Failed", { exact: true }).first()).toBeVisible();
  // A finished pass has nothing to cancel; the corner Close returns focus to the button that opened it.
  await expect(dialog.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("a reference's Full text shows a chip per attached file and the mockup's actions", async ({
  page,
  app,
}) => {
  await openApp(page, app);
  await page.getByRole("grid", { name: /^References in/ }).getByRole("row").nth(1).click();
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  const block = dock.getByRole("region", { name: "Full text" });
  await expect(block).toContainText("PDF attached");
  // Where the file came from is not shown in the block.
  await expect(block).not.toContainText("Imported from");
  // A PDF is attached, so Open PDF is a real link to the reader on this reference.
  await expect(block.getByRole("link", { name: "Open PDF" })).toHaveAttribute("href", /^#\/reader\?ref=/);
  await expect(block.getByRole("button", { name: "Open DOI in browser" })).toBeVisible();
  await expect(block.getByRole("button", { name: "Replace file…" })).toBeVisible();
});

test("a site's robot check waits for the person, with Skip this site; skipping ends its references for them to open", async ({
  page,
}) => {
  const page403 = { status: 403, headers: {}, body: "<title>Just a moment...</title>" };
  const app = await startLibraryApp({
    discoverHttp: {
      async get(url) {
        if (url.includes("europepmc")) return { status: 200, headers: {}, body: JSON.stringify({ resultList: { result: [] } }) };
        if (url.includes("doi.org")) return page403;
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
    await page.getByRole("button", { name: "Get full texts…" }).click();
    const dialog = page.getByRole("dialog", { name: /^Get full texts for / });
    const waiting = dialog.getByRole("status").filter({ hasText: "Waiting for you." });
    await expect(waiting).toContainText("doi.org asks you to confirm you are not a robot");
    await expect(waiting).toContainText("References on other sites keep going.");
    await waiting.getByRole("button", { name: "Skip this site" }).click();
    await expect(dialog.getByText("Finished", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("heading", { name: /^Open these yourself/ })).toBeVisible();
    await expect(waiting).toHaveCount(0);
  } finally {
    await app.close();
  }
});
