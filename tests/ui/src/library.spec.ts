import { readdir, readFile } from "node:fs/promises";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, type TestInfo } from "@playwright/test";
import { checkCss, volatileText } from "./checks.ts";
import { root } from "./fixtures.ts";
import { APP_ROUTE, openApp, rendererDir, test, type Watch, watch } from "./library-app.ts";

const KNOWN_ROUTE = new RegExp(`${APP_ROUTE.source}|^#/reader\\?ref=[^&#]+$`);

/** The checks every Library screen must pass, in both themes. */
async function checkScreen(page: Page, seen: Watch, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await test.step(`${name}: committed accessible tree`, async () => {
    // The tree is compared with machine-specific text (temp directory, port) replaced by placeholders.
    await page.evaluate((masks) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode())
        for (const [source, placeholder] of masks)
          node.nodeValue = (node.nodeValue ?? "").replace(new RegExp(source, "g"), placeholder);
    }, volatileText.map(([pattern, placeholder]) => [pattern.source, placeholder] as const));
    await expect.soft(page.locator("body")).toMatchAriaSnapshot({ name: `${name}.aria.yml` });
  });
  await test.step(`${name}: zero serious or critical axe violations`, async () => {
    const { violations } = await new AxeBuilder({ page }).analyze();
    const significant = violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""));
    await info.attach(`axe-${name}`, {
      body: JSON.stringify(significant, null, 2),
      contentType: "application/json",
    });
    expect
      .soft(
        significant.map((v) => ({
          rule: v.id,
          impact: v.impact,
          elements: v.nodes.map((n) => n.target),
        })),
      )
      .toEqual([]);
  });
  await test.step(`${name}: every local link and asset resolves`, async () => {
    const refs = await page.evaluate(() => {
      const urls = [
        ...document.querySelectorAll<HTMLAnchorElement>("a[href]"),
        ...document.querySelectorAll<HTMLLinkElement>("link[href]"),
      ].map((e) => e.getAttribute("href") ?? "");
      const sources = [...document.querySelectorAll<HTMLElement>("script[src], img[src]")].map(
        (e) => e.getAttribute("src") ?? "",
      );
      return [...urls, ...sources];
    });
    expect.soft(refs.length).toBeGreaterThan(0);
    for (const ref of refs) {
      if (ref.startsWith("#")) {
        // The reader is a route too (Open PDF, library.html -> reader.html), and carries the reference in its query.
        expect.soft(ref, "a hash link goes to a known route").toMatch(KNOWN_ROUTE);
        continue;
      }
      const response = await page.context().request.get(new URL(ref, page.url()).href);
      expect.soft(response.status(), ref).toBe(200);
    }
  });
  await test.step(`${name}: no visible text names the working title or an internal agent`, async () => {
    const text = await page.evaluate(() => `${document.title}\n${document.body.innerText}`);
    expect.soft(text).not.toMatch(/gentle|\bpi\b|subagent|posture/i);
  });
  expect.soft(seen.forbidden, "requests outside the static server").toEqual([]);
  expect.soft(seen.failed, "failed requests").toEqual([]);
  expect.soft(seen.errors, "console and uncaught errors").toEqual([]);
}

/** The custom properties the renderer's code sets with `style.setProperty("--x", …)`. */
async function propertiesSetByCode(): Promise<Set<string>> {
  const dir = `${root}packages/workbench-app/src/renderer`;
  const found = new Set<string>();
  for (const file of await readdir(dir, { recursive: true })) {
    if (!/\.tsx?$/.test(file)) continue;
    const text = await readFile(`${dir}/${file}`, "utf8");
    for (const match of text.matchAll(/setProperty\(\s*["'`](--[\w-]+)/g)) found.add(match[1] as string);
  }
  return found;
}

const rows = (page: Page) => page.getByRole("grid", { name: /^References in/ }).getByRole("row");

test("the table with a reference open passes every check", async ({ page, app }, info) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app);
  await expect(rows(page)).toHaveCount(19); // header + 12 in thesis + 6 in lab-shared
  await rows(page).nth(1).click();
  // library.html draws the whole reference in the dock, with no landmark of its own.
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  await expect(dock.getByRole("heading", { level: 2 })).toBeVisible();
  await expect(dock.getByRole("button", { name: "Copy citation", exact: true })).toBeVisible();
  await checkScreen(page, seen, info, "library-table");
});

test("the manager passes every check", async ({ page, app }, info) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/library/manage");
  await expect(page.getByRole("heading", { name: "Registered libraries" })).toBeVisible();
  await checkScreen(page, seen, info, "library-manager");
});

test("the import review after a completed import passes every check", async ({
  page,
  app,
}, info) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/library/import");
  await page.getByRole("textbox", { name: "Folder" }).fill("papers");
  await page.getByRole("button", { name: "Start import" }).click();
  const review = page.getByRole("table", { name: "One row per file" });
  await expect(review).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("summary")).toContainText("6 files");
  await checkScreen(page, seen, info, "library-import-review");
});

test("the renderer CSS holds the static colours and tokens rules", async ({ page, app }) => {
  await openApp(page, app);
  const hrefs = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((l) => l.href),
  );
  expect(hrefs.length).toBeGreaterThan(0);
  const tokens = await readFile(`${root}docs/design/tokens.css`, "utf8");
  const defined = new Set([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1] as string));
  // The build splits the styles by chunk (a lazy view's CSS is its own sheet), and the page loads them all into one
  // document: a `var(--x)` is defined when some loaded sheet defines `--x`. Nothing is exempt: a token no sheet
  // defines still fails.
  const sheets = new Map<string, string>();
  for (const href of hrefs) sheets.set(href, await (await page.context().request.get(href)).text());
  const loadedTokens = new Set(
    [...sheets.values()].flatMap((css) => [...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1] as string)),
  );
  let tokenSheets = 0;
  for (const [href, css] of sheets) {
    if (css.includes("--paper")) tokenSheets += 1;
    expect(checkCss(css, loadedTokens), `built ${href}`).toEqual([]);
  }
  expect(tokenSheets, "a built stylesheet defines the tokens").toBeGreaterThan(0);
  const sources = (await readdir(`${root}packages/workbench-app/src/renderer`, { recursive: true }))
    .filter((file) => file.endsWith(".css"))
    .map((file) => `${root}packages/workbench-app/src/renderer/${file}`);
  expect(sources.length).toBeGreaterThan(0);
  // A property the code itself sets on an element (pdf.js's `--total-scale-factor`) is defined at run time.
  const setByCode = await propertiesSetByCode();
  for (const file of sources) {
    expect(checkCss(await readFile(file, "utf8"), new Set([...defined, ...setByCode])), file).toEqual([]);
  }
  expect(rendererDir).toContain("dist/renderer");
});

test("arrow keys move the selection and Enter opens the reference in the dock", async ({
  page,
  app,
}) => {
  await openApp(page, app);
  const grid = page.getByRole("grid", { name: /^References in/ });
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  await expect(dock).toContainText("Select a reference");
  await grid.getByRole("row").nth(1).focus();
  await expect(grid.getByRole("row", { selected: true })).toHaveCount(1);
  const first = await grid.getByRole("row", { selected: true }).innerText();
  await page.keyboard.press("ArrowDown");
  const second = await grid.getByRole("row", { selected: true }).innerText();
  expect(second).not.toBe(first);
  await page.keyboard.press("ArrowUp");
  expect(await grid.getByRole("row", { selected: true }).innerText()).toBe(first);
  await page.keyboard.press("ArrowDown");
  await expect(dock).toContainText("Select a reference"); // moving does not open
  await page.keyboard.press("Enter");
  await expect(dock.getByRole("heading", { level: 2 })).toBeVisible();
  await expect(dock).not.toContainText("Select a reference");
  await expect(dock.getByRole("button", { name: "Copy citation", exact: true })).toBeVisible();
  // The Full text block as library.html draws it: a heading and a chip for what is attached.
  await expect(dock.getByRole("heading", { name: "Full text", level: 3 })).toBeVisible();
});

test("choosing a library in the switcher filters the table", async ({ page, app }) => {
  await openApp(page, app);
  const switcher = page.getByRole("tree", { name: "Libraries and collections" });
  const grid = page.getByRole("grid", { name: /^References in/ });
  const allLibraries = switcher.getByRole("treeitem", { name: /All libraries in the path/ });
  const labShared = switcher.getByRole("treeitem", { name: /Lab shared/ });
  await expect(switcher.getByRole("treeitem")).toHaveCount(3);
  await expect(allLibraries).toHaveAttribute("aria-selected", "true");
  await expect(grid.getByRole("row")).toHaveCount(19); // header + 12 thesis + 6 lab-shared
  await expect(grid.getByRole("columnheader", { name: "Library" })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: "Filter all libraries in the path" })).toBeVisible();
  const all = await grid.getByRole("row").count();
  await labShared.click();
  await expect(labShared).toHaveAttribute("aria-selected", "true");
  await expect(grid.getByRole("row")).toHaveCount(7); // header + 6
  for (const cell of await grid.locator("tbody .lib-chip").allInnerTexts()) {
    expect(cell).toBe("Lab shared");
  }
  await page.getByRole("searchbox", { name: "Filter this library" }).fill("mesh");
  await expect(grid.getByRole("row")).toHaveCount(3); // header + two titles with "mesh" in lab-shared
  await allLibraries.click();
  await page.getByRole("searchbox", { name: "Filter all libraries in the path" }).fill("");
  await expect(grid.getByRole("row")).toHaveCount(all);
});

test("Move up, then Save path, changes the order the server returns", async ({ page, app }) => {
  await openApp(page, app, "#/library/manage");
  const path = page.getByRole("list", { name: "This project reads, in order" });
  await expect(path.getByRole("listitem")).toHaveCount(2);
  const order = async () =>
    ((await app.call("library.libraries", {})) as { path: { id: string }[] }).path.map((l) => l.id);
  expect(await order()).toEqual(["thesis", "lab-shared"]);
  await expect(path.getByRole("button", { name: "Move Thesis up" })).toBeDisabled();
  await path.getByRole("button", { name: "Move Lab shared up" }).click();
  expect(await order(), "moving alone writes nothing").toEqual(["thesis", "lab-shared"]);
  await expect(path.getByRole("listitem").first()).toContainText("Lab shared");
  await page.getByRole("button", { name: "Save path" }).click();
  await expect(page.getByText("Path saved")).toBeVisible();
  expect(await order()).toEqual(["lab-shared", "thesis"]);
  // The read-only switch and the share select travel with the row, and are saved too.
  await path.getByRole("combobox", { name: "Share Thesis" }).selectOption("group");
  await page.getByRole("button", { name: "Save path" }).click();
  await expect
    .poll(async () => {
      const { path: saved } = (await app.call("library.libraries", {})) as {
        path: { id: string; policy?: { share?: string } }[];
      };
      return saved.find((l) => l.id === "thesis")?.policy?.share;
    })
    .toBe("group");
});

test("Rename needs the confirmation dialog", async ({ page, app }) => {
  const calls: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/rpc")) calls.push(request.postDataJSON().method);
  });
  await openApp(page, app, "#/library/manage");
  const nameOf = async () =>
    ((await app.call("library.libraries", {})) as { path: { id: string; name?: string }[] }).path.find(
      (l) => l.id === "thesis",
    )?.name;
  await page.getByRole("button", { name: "Rename Thesis…" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "New name" })).toBeFocused();
  // Focus is trapped: Tab never leaves the dialog.
  for (let step = 0; step < 6; step++) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await dialog.getByRole("textbox", { name: "New name" }).fill("Doctoral thesis");
  // identity.md Modals: a modal is never dismissed by Escape; the corner Close button cancels.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(calls).not.toContain("library.rename");
  expect(await nameOf()).toBe("Thesis");
  // Focus returns to the button that opened the dialog.
  await expect(page.getByRole("button", { name: "Rename Thesis…" })).toBeFocused();

  await page.getByRole("button", { name: "Rename Thesis…" }).click();
  await dialog.getByRole("textbox", { name: "New name" }).fill("Doctoral thesis");
  await dialog.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(calls).toContain("library.rename");
  expect(await nameOf()).toBe("Doctoral thesis");
  await expect(page.getByRole("table", { name: "Registered libraries" })).toContainText(
    "Doctoral thesis",
  );
});

test("an import shows its outcomes for every file", async ({ page, app }) => {
  await openApp(page, app, "#/library/import");
  // folder-import.html draws Choose folder…; the system chooser is not available over HTTP.
  await expect(page.getByRole("button", { name: "Choose folder…" })).toBeDisabled();
  await page.getByRole("textbox", { name: "Folder" }).fill("papers");
  const destination = page.getByRole("combobox", { name: "Destination library" });
  await expect(destination.locator("option")).toHaveText(["Thesis"]); // lab-shared is read-only
  await expect(page.getByTestId("precount")).toContainText("6");
  await expect(page.getByTestId("precount")).toContainText("1");
  await page.getByRole("button", { name: "Start import" }).click();
  const review = page.getByRole("table", { name: "One row per file" });
  await expect(review).toBeVisible({ timeout: 60_000 });
  // Nothing is dropped: one row per file, each with an outcome in words. The header is a row: 1 + 6 files.
  // (S14: no file is ambiguous any more, so there is no open candidates row.)
  await expect(review.getByRole("row")).toHaveCount(7);
  await expect(review.getByRole("row", { name: /broken\.pdf/ })).toContainText("Failed");
  await expect(review.getByRole("row", { name: /known\.pdf/ })).toContainText(
    "Already in the library",
  );
  await expect(review.getByRole("row", { name: /new-a\.pdf/ })).toContainText("Kept as file only");
  const summary = page.getByTestId("summary");
  await expect(summary).toContainText("6 files");
  await expect(summary).toContainText("1 failed");
  await expect(summary).toContainText("1 already in the library");
  await expect(summary).toContainText("1 file was not a PDF");
  // The filter chips carry the same counts and narrow the list.
  await page.getByRole("group", { name: "Filter by outcome" }).getByRole("button", { name: /^Failed/ }).click();
  await expect(review.getByRole("row")).toHaveCount(2);
  await page.getByRole("group", { name: "Filter by outcome" }).getByRole("button", { name: /^All/ }).click();
  await expect(review.getByRole("row")).toHaveCount(7);
  // S14: the files that could not be identified wait in the documents to review; no source was made by the import.
  const { documents } = (await app.call("imports.list", {})) as { documents: { state: string }[] };
  expect(documents.filter((document) => document.state === "waiting")).toHaveLength(4);
});

test("folder import describes the stages as the canonical mockup does", async ({ page, app }) => {
  await openApp(page, app, "#/library/import");
  await expect(page.getByText("Every file gets a row in the review, and nothing is dropped. The three stages are shown together here; in the app they follow one another.", { exact: true })).toBeVisible();
});

test("an import shows progress, and Cancel then Resume work", async ({ page, app }) => {
  await app.bigFolder("big", 60);
  await openApp(page, app, "#/library/import");
  await page.getByRole("textbox", { name: "Folder" }).fill("big");
  await page.getByRole("button", { name: "Start import" }).click();
  const progress = page.getByRole("progressbar");
  await expect(progress).toBeVisible();
  await expect(page.getByTestId("file-count")).toHaveText(/^File \d+ of 60$/);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Cancelled")).toBeVisible({ timeout: 60_000 });
  const resume = page.getByRole("button", { name: "Resume" });
  await expect(resume).toBeEnabled();
  await resume.click();
  const review = page.getByRole("table", { name: "One row per file" });
  await expect(review).toBeVisible({ timeout: 120_000 });
  await expect(page.getByTestId("summary")).toContainText("60 files");
  // What the cancelled run imported comes back as already in the library; nothing is duplicated.
  const tasks = (await app.call("tasks.list", {})) as {
    tasks: { state: string; result?: { counts: Record<string, number> } }[];
  };
  expect(tasks.tasks.map((t) => t.state)).toContain("cancelled");
  const last = tasks.tasks.at(-1);
  expect(last?.state).toBe("done");
});

test("reloading the window shows the import again", async ({ page, app }) => {
  await app.bigFolder("big", 60);
  await openApp(page, app, "#/library/import");
  await page.getByRole("textbox", { name: "Folder" }).fill("big");
  await page.getByRole("button", { name: "Start import" }).click();
  await expect(page.getByRole("progressbar")).toBeVisible();
  await page.reload({ waitUntil: "load" });
  // The task lives in the server: the reloaded window finds it again. The window takes about as long
  // to start as the server takes to read 60 files, so it is running or already read.
  await expect(page.getByRole("heading", { name: "Progress" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("file-count")).toHaveText(/^(File \d+ of 60|60 of 60 files read)$/);
  await expect(page.getByRole("textbox", { name: "Folder" })).toHaveValue("big");
  await expect(page.getByRole("table", { name: "One row per file" })).toBeVisible({
    timeout: 60_000,
  });
});

test("Look up DOIs online is drawn unavailable, and Start import never asks for a lookup", async ({ page, app }) => {
  await openApp(page, app, "#/library/import");
  const online = page.getByRole("switch", { name: "Look up DOIs online" });
  await expect(online).toHaveAttribute("aria-checked", "false");
  await expect(online).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("Needs a network grant")).toBeVisible();
  await page.getByRole("textbox", { name: "Folder" }).fill("papers");
  await online.click({ force: true });
  await expect(online).toHaveAttribute("aria-checked", "false");
  await page.getByRole("button", { name: "Start import" }).click();
  await expect(page.getByRole("table", { name: "One row per file" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("library changes elsewhere refresh what is shown", async ({ page, app }) => {
  await openApp(page, app);
  const grid = page.getByRole("grid", { name: /^References in/ });
  const before = await grid.getByRole("row").count();
  const started = (await app.call("import.folder.start", {
    folder: "papers",
    libraryId: "thesis",
    lookupOnline: false,
  })) as { taskId: string };
  expect(started.taskId).toMatch(/^T-/);
  // S14: a folder import only fills the documents to review; nothing enters a library until a person promotes it.
  await expect.poll(async () => ((await app.call("imports.list", {})) as { documents: unknown[] }).documents.length, {
    timeout: 60_000,
  }).toBeGreaterThan(0);
  await expect(grid.getByRole("row")).toHaveCount(before);
  const { documents } = (await app.call("imports.list", {})) as { documents: { id: string }[] };
  await app.call("imports.promote", { id: documents[0]!.id, libraryId: "thesis" });
  await expect(grid.getByRole("row")).not.toHaveCount(before, { timeout: 60_000 });
});

test("the main tabs use a roving tabindex; arrows move focus, Enter follows the link", async ({
  page,
  app,
}) => {
  await openApp(page, app);
  const tabs = page.getByRole("tablist", { name: "Library views" }).getByRole("tab");
  await expect(tabs).toHaveText(["References", "Bibliometrics", "Libraries", "Import"]);
  await expect(tabs.nth(0)).toHaveAttribute("tabindex", "0");
  await expect(tabs.nth(1)).toHaveAttribute("tabindex", "-1");
  await tabs.nth(0).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(1)).toHaveAttribute("tabindex", "0");
  await expect(tabs.nth(0)).toHaveAttribute("tabindex", "-1");
  // Arrows move focus without changing the route (library.html: "Enter follows the real link").
  const hash = new URL(page.url()).hash;
  expect(hash).not.toMatch(/\/library\/(bibliometrics|manage|import)/);
  await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(2)).toBeFocused();
  await page.keyboard.press("End");
  await expect(tabs.nth(3)).toBeFocused();
  await page.keyboard.press("ArrowRight"); // wraps around
  await expect(tabs.nth(0)).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(tabs.nth(3)).toBeFocused();
  expect(new URL(page.url()).hash).toBe(hash);
  await page.keyboard.press("Enter");
  await expect.poll(() => new URL(page.url()).hash).toBe("#/library/import");
  // The activity bar marks where we are.
  await expect(page.getByRole("link", { name: "Library", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("keyboard focus shows a teal ring on every kind of control", async ({ page, app }) => {
  await openApp(page, app, "#/library/manage");
  const ring = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.color = "var(--primary)";
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });
  await page.getByRole("link", { name: "Library", exact: true }).focus();
  const seen = new Set<string>();
  for (let step = 0; step < 40; step++) {
    await page.keyboard.press("Tab");
    const state = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const style = getComputedStyle(el);
      return {
        kind: `${el.tagName.toLowerCase()}${el.getAttribute("role") ? `[${el.getAttribute("role")}]` : ""}`,
        painted: `${style.boxShadow} ${style.outlineColor} ${style.outlineStyle} ${style.borderColor}`,
      };
    });
    if (state.kind === "body") break; // focus left the page
    expect(state.painted, `focus ring on ${state.kind}`).toContain(ring);
    seen.add(state.kind);
  }
  expect([...seen]).toEqual(expect.arrayContaining(["a", "button", "button[switch]", "button[tab]", "a[tab]", "select", "div[tabpanel]"]));
});

test("every row of the references table, and every cell in it, shows the pointer: the row opens the reference", async ({ page, app }) => {
  await openApp(page, app);
  const grid = page.getByRole("grid", { name: /^References in/ });
  await expect(grid.getByRole("row")).not.toHaveCount(0);
  const cursors = await grid.evaluate((table) =>
    [...table.querySelectorAll("tbody tr")].flatMap((row) =>
      [row, ...row.children].map((el) => getComputedStyle(el).cursor),
    ),
  );
  expect(cursors.length).toBeGreaterThan(0);
  expect(new Set(cursors)).toEqual(new Set(["pointer"]));
});
