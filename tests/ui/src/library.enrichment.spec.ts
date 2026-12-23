import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { openApp, startLibraryApp, test, watch } from "./library-app.ts";

/**
 * Enriching references (library-enrichment.html, an agent draft; ADR-0010 decision 2 and its amendment of 2026-12-10):
 * the reference says whether a database was asked, and the library-wide pass is held half way, cancelled and finished.
 */
const serious = async (page: Page) =>
  (await new AxeBuilder({ page }).analyze()).violations
    .filter((v) => ["serious", "critical"].includes(v.impact ?? ""))
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);

/** A Crossref that answers each lookup only when the test lets it. */
function gatedCrossref() {
  let open = false;
  const waiting: (() => void)[] = [];
  return {
    asked: () => waiting.length,
    one: () => waiting.shift()?.(),
    release() {
      open = true;
      for (const answer of waiting.splice(0)) answer();
    },
    http: {
      async get(url: string) {
        if (!url.startsWith("https://api.crossref.org/")) return { status: 404, headers: {}, body: "" };
        if (!open) await new Promise<void>((resolve) => waiting.push(resolve));
        return { status: 200, headers: {}, body: JSON.stringify({ message: { volume: "131", publisher: "Recorded Press" } }) };
      },
    },
  };
}

test("a pass over the library is followed, cancelled after the reference in progress, and finished by a second one", async ({ page }) => {
  const crossref = gatedCrossref();
  const app = await startLibraryApp({ discoverHttp: crossref.http });
  try {
    const seen = await watch(page, app.origin);
    await openApp(page, app);
    const opener = page.getByRole("button", { name: "Enrich references…" });
    const dialog = page.getByRole("dialog", { name: /^Enrich references in / });
    await opener.click();
    await expect(dialog).toContainText("references are not enriched");
    await expect(dialog.getByText("Running in the background")).toBeVisible();
    await expect(dialog).toContainText("Looking up");
    await expect.poll(crossref.asked).toBe(1);
    expect(await serious(page)).toEqual([]);

    // The server must have the cancel before the database answers, or the pass goes on to the next reference.
    const cancelled = page.waitForResponse((response) => (response.request().postData() ?? "").includes("library.enrichments.cancel"));
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await cancelled;
    crossref.one();
    await expect(dialog.getByText("Cancelled", { exact: true })).toBeVisible();
    await expect(dialog.locator("dl.counts > div").filter({ hasText: "Enriched" }).locator("dd")).toHaveText("1");
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(opener).toBeFocused();

    crossref.release();
    await opener.click();
    await expect(dialog.getByText("Finished", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Cancel" })).toHaveCount(0);
    const left = (await app.call("library.enrichments.preview", {})) as { lookable: number };
    expect(left.lookable).toBe(0);
    expect(seen.errors, "console and uncaught errors").toEqual([]);
  } finally {
    crossref.release();
    await app.close();
  }
});

test("one reference says it was never asked about, then which database answered and what it filled", async ({ page }) => {
  const crossref = gatedCrossref();
  crossref.release();
  const app = await startLibraryApp({ discoverHttp: crossref.http });
  try {
    await openApp(page, app);
    await page.getByRole("grid", { name: /^References in/ }).getByRole("row").nth(1).click();
    const block = page.getByRole("region", { name: "Enrichment" });
    await expect(block).toContainText("Not enriched");
    await expect(block).toContainText("unknown, not absent");
    await block.getByRole("button", { name: "Enrich this reference" }).click();
    await expect(block).toContainText("From Crossref on 2026-10-25");
    await expect(block).toContainText("Filled:");
    expect(await serious(page)).toEqual([]);
  } finally {
    await app.close();
  }
});
