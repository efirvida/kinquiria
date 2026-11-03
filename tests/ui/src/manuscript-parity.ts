import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { LibraryApp } from "./library-app.ts";

const FOLDER = "manuscript";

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
 * The sample project of manuscript.html: sections beside main.tex and a bibliography, and one
 * agent proposal waiting (the mockup draws one). The fixture's second proposal is the stale one
 * the mockup has no state for, so it is rejected here.
 */
export async function seedManuscriptParity(app: LibraryApp): Promise<void> {
  const folder = join(app.fixture.projectDir, FOLDER);
  await mkdir(join(folder, "sections"), { recursive: true });
  await writeFile(join(folder, "sections", "results.tex"), RESULTS);
  await writeFile(join(folder, "sections", "methods.tex"), METHODS);
  await writeFile(join(folder, "refs.bib"), REFS);
  const { proposals } = (await app.call("manuscript.proposals", { path: `${FOLDER}/main.tex` })) as {
    proposals: { id: string; status: string; inputsChanged?: boolean }[];
  };
  for (const proposal of proposals.filter((item) => item.status === "stale" || item.inputsChanged))
    await app.call("manuscript.decide", { proposalId: proposal.id, decision: "reject", confirmed: true });
}

/** The state manuscript.html draws: main.tex, sections/results.tex and refs.bib are open, main.tex is the one being read. */
export async function openManuscriptParity(page: Page): Promise<void> {
  const tree = page.getByRole("tree", { name: "Project files" });
  await tree.getByRole("treeitem", { name: "sections" }).click();
  await tree.getByRole("treeitem", { name: "results.tex" }).click();
  await tree.getByRole("treeitem", { name: "refs.bib" }).click();
  await page.getByRole("tab", { name: /^refs\.bib/ }).waitFor();
  await tree.getByRole("treeitem", { name: "main.tex" }).click();
  await page.getByRole("textbox", { name: "main.tex source" }).waitFor();
}
