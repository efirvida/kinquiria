import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { LibraryApp } from "./library-app.ts";

const FOLDER = "manuscript";

/** The states of files-manuscript.html: the dock tab it opens on, and the open completion (#complete). */
export type FilesManuscriptState = "proposals" | "complete" | "comments" | "build" | "agent";

const RESULTS = String.raw`\section{Results}
Across 48 coupons the mean life to failure rose to 231\,400 cycles.
`;
const METHODS = String.raw`\section{Methods}
Forty-eight bonded coupons were tested under variable-amplitude loading.
`;
const REFS = `@article{okafor2023,
  author = {Okafor, J.},
  title = {Spectrum loading of bonded joints},
  year = {2023}
}
`;

/**
 * The sample project of files-manuscript.html: sections beside main.tex and a bibliography, main.tex named as the
 * project's main manuscript (`locations.manuscript`), and one agent proposal waiting (the mockup draws one). The fixture's
 * second proposal is the stale one the mockup has no state for, so it is rejected here. main.tex itself is left as the
 * fixture wrote it: a proposal is made against its bytes, and an edit would make it stale.
 */
export async function seedManuscriptParity(app: LibraryApp): Promise<void> {
  const folder = join(app.fixture.projectDir, FOLDER);
  await mkdir(join(folder, "sections"), { recursive: true });
  await writeFile(join(folder, "sections", "results.tex"), RESULTS);
  await writeFile(join(folder, "sections", "methods.tex"), METHODS);
  await writeFile(join(folder, "refs.bib"), REFS);
  const descriptor = join(app.fixture.projectDir, "project.yaml");
  const yaml = await readFile(descriptor, "utf8");
  // The derived project.yaml names the manuscript folder; the researcher's main manuscript is a file (ADR-0025 decision 3).
  const named = yaml.replace(/(\n {2}manuscript:\n {4}path: )manuscript\n/, `$1${FOLDER}/main.tex\n`);
  if (named === yaml) throw new Error(`the fixture's project.yaml has changed shape:\n${yaml}`);
  await writeFile(descriptor, named);
  const { proposals } = (await app.call("manuscript.proposals", { path: `${FOLDER}/main.tex` })) as {
    proposals: { id: string; status: string; inputsChanged?: boolean }[];
  };
  for (const proposal of proposals.filter((item) => item.status === "stale" || item.inputsChanged))
    await app.call("manuscript.decide", { proposalId: proposal.id, decision: "reject", confirmed: true });
}

/**
 * The state files-manuscript.html draws, reached the way a person reaches it: main.tex, sections/results.tex (with an
 * unsaved edit) and refs.bib are open and main.tex is the one being read; then the dock tab, or for #complete the caret
 * after the `\cite{` of the introduction, which opens the list of citations.
 */
export async function openManuscriptParity(page: Page, state: FilesManuscriptState): Promise<void> {
  const tree = page.getByRole("tree", { name: "Project files" });
  await tree.getByRole("treeitem", { name: /^manuscript\// }).click();
  await tree.getByRole("treeitem", { name: /^sections\// }).click();
  await tree.getByRole("treeitem", { name: /^results\.tex/ }).click();
  const results = page.getByRole("textbox", { name: "results.tex source" });
  await results.waitFor({ state: "attached" });
  await results.focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("% ");
  await page.getByRole("tab", { name: /^results\.tex/ }).locator(".mod-dot").waitFor();
  await tree.getByRole("treeitem", { name: /^refs\.bib/ }).click();
  await page.getByRole("tab", { name: /^refs\.bib/ }).waitFor();
  await tree.getByRole("treeitem", { name: /^main\.tex/ }).click();
  const source = page.getByRole("textbox", { name: "main.tex source" });
  await source.waitFor({ state: "attached" });
  const dock = page.getByRole("complementary", { name: "Dock" });
  await dock.getByRole("tab", { name: "Proposals" }).waitFor();
  if (state === "complete") {
    // The caret goes just after the `\cite{` of line 8 ("Joints fail by cumulative damage \cite{adaptive}.").
    await source.focus();
    // Go to line 8 (the editor's own Ctrl+G), then walk the caret along it: lines wrap, so Up and Down would move by row.
    await page.keyboard.press("Control+G");
    await page.keyboard.type("8");
    await page.keyboard.press("Enter");
    const bar = page.getByRole("contentinfo", { name: "Status bar" });
    await bar.getByRole("button", { name: /^Ln 8, Col \d+$/ }).waitFor();
    await page.keyboard.press("Home");
    // One key at a time, until the status bar says the caret is just after `\cite{` (column 40).
    for (let step = 0; step < 60; step++) {
      const text = await bar.getByRole("button", { name: /^Ln \d+, Col \d+$/ }).innerText();
      const column = Number(/Col (\d+)/.exec(text)?.[1]);
      if (text.startsWith("Ln 8,") && column >= 40) break;
      await page.keyboard.press(text.startsWith("Ln 8,") ? "ArrowRight" : "Home");
    }
    await page.getByRole("listbox", { name: "Citations from the library" }).waitFor();
  } else if (state !== "proposals") {
    await dock.getByRole("tab", { name: state === "comments" ? "Comments" : state === "build" ? "Build" : "Agent" }).click();
  }
}
