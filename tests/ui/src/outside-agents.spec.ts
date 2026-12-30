import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";
import { writeProjectFile } from "./suggestion-seed.ts";

test("a person lets another program in, and answers here when it wants to change a script", async ({ page, app }) => {
  writeProjectFile(app, "analysis/fit.py", "print(1)\n");
  await openApp(page, app, "#/settings/models/outside");
  const section = page.getByRole("region", { name: "Work from another program" });
  await expect(section.getByRole("heading")).toBeInViewport();
  await expect(section.getByText("Nothing in this project is given to another program.")).toBeVisible();
  await expect(section.getByRole("button", { name: "Copy" })).toHaveCount(0);
  await section.getByRole("combobox", { name: "What they may do" }).selectOption("Read, suggest and run analyses");
  await expect(section.getByText("claude mcp add kinquiria -- /opt/Kinquiria.AppImage mcp /home/ana/fatigue")).toBeVisible();
  await section.getByRole("combobox", { name: "How to connect it" }).selectOption("Codex");
  await expect(section.getByText("codex mcp add kinquiria-fatigue -- /opt/Kinquiria.AppImage mcp /home/ana/fatigue")).toBeVisible();
  await section.getByRole("checkbox", { name: "Lab shared" }).click();
  await expect(section.getByRole("checkbox", { name: "Lab shared" })).not.toBeChecked();

  const waiting = new Map<number, (text: string) => void>();
  const codex = app.server.outside((line) => {
    const { id, result, error } = JSON.parse(line);
    waiting.get(id)?.(result?.content?.[0]?.text ?? error?.message ?? "");
  }, "codex-mcp-client");
  const use = (name: string, given: object) =>
    new Promise<string>((resolve) => {
      const id = waiting.size + 1;
      waiting.set(id, resolve);
      codex.receive(JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: given } }));
    });
  expect(await use("library_sources", {})).not.toContain("lab-shared");
  await expect(section.getByText(/^Codex used it/)).toBeVisible();

  const { revision } = JSON.parse(await use("script_read", { path: "analysis/fit.py" }));
  const changed = use("script_edit", { path: "analysis/fit.py", from: 1, to: 1, source: "print(2)", baseRevision: revision });
  await page.getByRole("link", { name: "Agent", exact: true }).click();
  await page.getByRole("option", { name: /^Codex/ }).click();
  await expect(page.getByRole("textbox", { name: "Message the agent" })).toHaveCount(0);
  await expect(page.getByText("You talk with Codex in its own window.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Allow", exact: true })).toBeVisible();
  await expect(page.getByText("Don’t ask again")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Cancel/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  await changed;
  expect(readFileSync(join(app.fixture.projectDir, "analysis/fit.py"), "utf8")).toBe("print(2)\n");
});
