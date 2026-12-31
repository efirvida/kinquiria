import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";

type Workbench = { request(method: string, params: object): Promise<Record<string, string>> };

/**
 * The real application makes the PNG of a drawing. It is asked of Electron itself: a library of pictures that works in Node can end
 * its process there, because the two bring the same system libraries.
 */
export async function drawsFigure(page: Page, projectDir: string): Promise<void> {
  await mkdir(join(projectDir, "figures"), { recursive: true });
  await writeFile(
    join(projectDir, "figures/curve.svg"),
    `<svg xmlns="http://www.w3.org/2000/svg" width="100pt" height="50pt"><rect width="60" height="20" fill="#06c"/><text x="4" y="40" font-size="12">Cycles</text></svg>`,
  );
  const ask = (method: string, params: object) =>
    page.evaluate(([name, given]) => (window as unknown as { workbench: Workbench }).workbench.request(name as string, given as object), [method, params] as const);
  const { path } = await ask("figures.create", { name: "life", pictures: ["figures/curve.svg"] });
  const { png } = await ask("figures.make", { path: path as string });
  const bytes = await readFile(join(projectDir, png as string));
  expect(bytes.subarray(1, 4).toString("latin1")).toBe("PNG");
  expect(bytes.readUInt32BE(16), "its width in pixels").toBeGreaterThan(300);
}
