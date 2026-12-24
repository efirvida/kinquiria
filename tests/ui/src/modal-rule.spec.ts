import { expect, type Page } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

/**
 * The unified modal rule (identity.md, Modals; owner L119): a corner Close icon button with no text, no Escape,
 * a soft blurred scrim, Tab kept inside and focus back on the opener.
 */
interface Case {
  name: string;
  route: string;
  open(page: Page): Promise<{ opener: ReturnType<Page["locator"]>; dialog: ReturnType<Page["locator"]> }>;
}

/** The dialogs of the manager's "Add library" menu, which the focus goes back to. */
async function fromAdd(page: Page, item: string) {
  const opener = page.getByRole("button", { name: "Add library", exact: true });
  await opener.click();
  await page.getByRole("menuitem", { name: item }).click();
  return { opener, dialog: page.getByRole("dialog", { name: /^(New library|Add an existing library)$/ }) };
}

const cases: Case[] = [
  {
    name: "New note (Notes)",
    route: "#/notes",
    async open(page) {
      const opener = page.getByRole("main").getByRole("button", { name: "New note" });
      await opener.click();
      return { opener, dialog: page.getByRole("dialog", { name: "New note" }) };
    },
  },
  {
    name: "New theme (Taxonomy)",
    route: "#/library/taxonomy",
    async open(page) {
      const opener = page.getByRole("main").getByRole("button", { name: "New theme" });
      await opener.click();
      return { opener, dialog: page.getByRole("dialog", { name: "New theme" }) };
    },
  },
  {
    name: "New keyword (Keywords)",
    route: "#/library/keywords",
    async open(page) {
      const opener = page.getByRole("toolbar", { name: "Keyword filters", exact: true }).getByRole("button", { name: "New", exact: true });
      await opener.click();
      await page.getByRole("menuitem", { name: "New keyword…" }).click();
      return { opener, dialog: page.getByRole("dialog", { name: "New keyword" }) };
    },
  },
  {
    name: "Add an existing folder (library manager)",
    route: "#/library/manage",
    open: (page) => fromAdd(page, "Add an existing folder…"),
  },
  {
    name: "New library (library manager)",
    route: "#/library/manage",
    open: (page) => fromAdd(page, "New library…"),
  },
  {
    name: "Complete your libraries (References)",
    route: "#/library",
    async open(page) {
      const opener = page.getByRole("toolbar", { name: "Library filters" }).getByRole("button", { name: "More", exact: true });
      await opener.click();
      await page.getByRole("menuitem", { name: "Complete your libraries…" }).click();
      return { opener, dialog: page.getByRole("dialog", { name: "Complete your libraries" }) };
    },
  },
];

for (const item of cases) {
  test(`modal rule: ${item.name}`, async ({ page, app }) => {
    await openApp(page, app, item.route);
    const { opener, dialog } = await item.open(page);
    await expect(dialog).toBeVisible();

    const close = dialog.getByRole("button", { name: "Close", exact: true });
    await expect(close).toHaveCount(1);
    await expect(close).toHaveClass(/dialog-close/);
    await expect(close).toHaveAttribute("title", "Close");
    expect((await close.innerText()).trim()).toBe("");
    // Top right corner of the dialog.
    const box = (await dialog.boundingBox())!;
    const at = (await close.boundingBox())!;
    expect(at.y - box.y).toBeLessThan(24);
    expect(box.x + box.width - (at.x + at.width)).toBeLessThan(24);

    // The scrim is soft: blurred, with an alpha below 0.25.
    const scrim = await dialog.evaluate((el) => {
      const style = getComputedStyle(el.closest(".scrim") ?? el.parentElement!);
      return { filter: style.backdropFilter, background: style.backgroundColor };
    });
    expect(scrim.filter).toMatch(/blur\(/);
    const alpha = Number(/rgba?\([^)]*?,\s*([\d.]+)\)|\/\s*([\d.]+)\)/.exec(scrim.background)?.slice(1).find(Boolean) ?? 1);
    expect(alpha).toBeLessThan(0.25);
    expect(alpha).toBeGreaterThan(0);

    // Escape does not close it.
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();

    // Tab stays inside.
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("Tab");
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }

    await close.click();
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  });
}
