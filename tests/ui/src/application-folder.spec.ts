import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

// ADR-0067 decision 7: the application's folder is not edited, read or listed as files. The page is the real
// Files view over the real server; the refusals are asked of the server's own methods, as an outside caller would.

const DESCRIPTOR = ".kinquiria/project.yaml";
const REFUSAL = "application_folder: This folder belongs to the application and is not edited as a file";

test("the Files view shows no application folder, and the file methods refuse it", async ({ page, app }) => {
  const descriptor = join(app.fixture.projectDir, DESCRIPTOR);
  const before = readFileSync(descriptor, "utf8");
  await openApp(page, app, "#/files");
  await expect(page.getByRole("tree", { name: "Project files" })).toBeVisible();
  await expect(page.getByRole("treeitem", { name: /\.kinquiria/ })).toHaveCount(0);

  for (const [method, params] of [
    ["files.tree", { dir: ".kinquiria", includeHidden: true }],
    ["files.read", { path: DESCRIPTOR }],
    ["files.read2", { path: `./${DESCRIPTOR}` }],
    ["files.write", { path: DESCRIPTOR, text: "name: hijacked\n", baseRevision: "sha256:0" }],
    ["files.create", { path: ".kinquiria/new.txt", text: "x" }],
    ["files.mkdir", { path: ".Kinquiria/sub" }],
    ["files.rename", { from: DESCRIPTOR, to: "stolen.yaml" }],
    ["files.rename", { from: "manuscript/main.tex", to: ".kinquiria/main.tex" }],
    ["files.delete", { path: "analysis/../.kinquiria/project.yaml", revision: "sha256:0" }],
  ] as const)
    await expect(app.call(method, params), `${method} ${JSON.stringify(params)}`).rejects.toThrow(REFUSAL);

  expect(readFileSync(descriptor, "utf8")).toBe(before);
  const root = (await app.call("files.tree", { includeHidden: true })) as { entries: { name: string }[] };
  expect(root.entries.map((entry) => entry.name)).not.toContain(".kinquiria");
});
