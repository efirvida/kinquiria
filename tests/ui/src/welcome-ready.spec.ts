import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect as baseExpect, test } from "@playwright/test";
import { root } from "./fixtures.ts";
import { startServer } from "./server.ts";
import { captureWindow, launchStartup, startupPage } from "./startup-electron.ts";

const expect = baseExpect.configure({ timeout: 30_000 });
const MODEL = "Xenova/multilingual-e5-small";

/** A program on the PATH that prints one line for `--version`. */
async function program(dir: string, name: string, text: string) {
  await writeFile(join(dir, name), `#!/bin/sh\necho "${text}"\n`);
  await chmod(join(dir, name), 0o755);
}

/** Welcome with no project open, on a computer made to have (or lack) each thing, in real Electron. */
async function welcome(
  info: { project: { name: string } },
  setup: (c: { dir: string; bin: string; global: string }) => Promise<void>,
  run: (page: import("@playwright/test").Page, shot: (name: string) => Promise<void>) => Promise<void>,
) {
  const dir = await mkdtemp(join(tmpdir(), "wb-ready-"));
  const bin = join(dir, "bin");
  const global = join(dir, "global");
  await mkdir(bin);
  await mkdir(join(dir, "home"), { recursive: true });
  await mkdir(global, { recursive: true });
  await setup({ dir, bin, global });
  const app = await launchStartup(dir, join(global, "libraries.json"), undefined, { PATH: bin });
  const output = join(root, "tests/ui/test-results/welcome-ready");
  await mkdir(output, { recursive: true });
  try {
    const page = await startupPage(app, info.project.name);
    await expect(page.getByRole("main", { name: "Welcome", exact: true })).toBeVisible();
    await run(page, async (name) => {
      await page.evaluate(() => document.fonts.ready);
      await captureWindow(app, join(output, `${name}-app-${info.project.name}.png`));
    });
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
}

const checklist = (page: import("@playwright/test").Page) => page.getByRole("complementary", { name: "Getting ready" });
const line = (page: import("@playwright/test").Page, title: string | RegExp) =>
  checklist(page).getByRole("listitem").filter({ has: page.getByText(title) });

test("Welcome's Getting ready says what is missing on an empty computer, fetches nothing and opens no project", { tag: "@real" }, async ({}, info) => {
  await welcome(info, async () => {}, async (page, shot) => {
    const list = checklist(page);
    await expect(list.getByRole("listitem")).toHaveCount(5);
    await expect(list).toContainText("0 of 3 required steps done. You can open a project at any time.");
    await expect(line(page, "Connect a model provider")).toContainText("No provider is connected.");
    await expect(line(page, "Notebook environments: pixi not found")).toBeVisible();
    await expect(line(page, "Documents: no LaTeX or Tectonic found")).toContainText("Without one, Build says so");
    await expect(line(page, "Search model: not installed")).toContainText("Search works by words without it.");
    // Fetches are drawn, unavailable, with the reason; the links to Settings say that a project is needed first.
    for (const name of ["Install…", "Download…"]) {
      for (const button of await list.getByRole("button", { name, exact: true }).all()) {
        await expect(button).toHaveAttribute("aria-disabled", "true");
        await expect(button).toHaveAttribute("title", /^Not yet available: /);
      }
    }
    await expect(list.getByRole("button", { name: "Install…" })).toHaveCount(2);
    await expect(list.getByRole("button", { name: "Download…" })).toHaveCount(1);
    for (const link of await list.getByRole("link").all()) {
      await expect(link).toHaveAttribute("aria-disabled", "true");
      await expect(link).toHaveAttribute("title", "Open a project first: Settings needs one");
    }
    await expect(list.getByRole("link", { name: "Settings > Providers" })).toBeVisible();
    await expect(list.getByRole("link", { name: "Settings > LaTeX" })).toBeVisible();
    await expect(page.getByRole("main", { name: "Welcome", exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await shot("empty");
  });
});

test("Welcome's Getting ready says what was found: provider, pixi, TeX with versions, and the search model", { tag: "@real" }, async ({}, info) => {
  await welcome(
    info,
    async ({ bin, global }) => {
      await program(bin, "pixi", "pixi 0.99.1");
      await program(bin, "latexmk", "Latexmk, John Collins, version 4.86");
      const model = join(global, "models", "embeddings", MODEL);
      await mkdir(join(model, "onnx"), { recursive: true });
      await writeFile(join(model, "config.json"), "{}");
      await writeFile(join(model, "onnx", "model_quantized.onnx"), "x");
      await writeFile(
        join(global, "providers.json"),
        JSON.stringify({ ollama: { id: "ollama", authMethod: "local", baseUrl: "http://127.0.0.1:11434", connected: true, models: [] } }),
      );
    },
    async (page, shot) => {
      const list = checklist(page);
      await expect(line(page, "Connect a model provider")).toContainText("Ollama (local) · no key kept by the application");
      await expect(line(page, "Notebook environments: pixi found")).toContainText("0.99.1");
      await expect(line(page, "Notebook environments: pixi found")).toContainText("Nothing is downloaded now.");
      await expect(line(page, "Documents: latexmk found")).toContainText("4.86");
      await expect(line(page, "Search model: Xenova/multilingual-e5-small installed")).toContainText("Search by meaning is on.");
      await expect(list.getByRole("button", { name: "Install…" })).toHaveCount(0);
      await expect(list.getByRole("button", { name: "Download…" })).toHaveCount(0);
      // The sandbox line is whatever this computer has: the words follow the fact.
      const sandbox = list.getByRole("listitem").filter({ hasText: /^Sandbox: bubblewrap/ });
      await expect(sandbox).toHaveCount(1);
      await shot("found");
    },
  );
});

test("welcome-ready.html: the draft page the checklist is built from, in this theme", async ({ browser }, info) => {
  const server = await startServer();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  try {
    const page = await context.newPage();
    await page.goto(`${server.origin}/mockups/welcome-ready.html`);
    await page.evaluate((theme) => {
      document.documentElement.dataset.theme = theme;
    }, info.project.name);
    await page.evaluate(() => document.fonts.ready);
    const output = join(root, "tests/ui/test-results/welcome-ready");
    await mkdir(output, { recursive: true });
    await page.screenshot({ path: join(output, `empty-mockup-${info.project.name}.png`) });
    await expect(page.getByRole("complementary", { name: "Getting ready" }).getByRole("listitem")).toHaveCount(5);
  } finally {
    await context.close();
    await server.close();
  }
});
