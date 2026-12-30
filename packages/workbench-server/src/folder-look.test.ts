import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { lookAtFolder } from "./folder-look.js";

async function withFolder(
  files: Record<string, string>,
  run: (root: string) => Promise<void>,
): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "wb-look-"));
  try {
    for (const [path, content] of Object.entries(files)) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), content);
    }
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("a thesis: the document that brings in the others, its own list of references, and the PDFs", () =>
  withFolder(
    {
      "abstract.tex": "\\documentclass{article}\\begin{document}Short\\end{document}",
      "thesis.tex":
        "\\documentclass[12pt]{own}\\begin{document}\\input{one/text}\\include{two}\\bibliography{refs-of-mine}\\end{document}",
      "one/text.tex": "\\chapter{One}",
      "two.tex": "% \\documentclass{article}\n\\chapter{Two}",
      "one/draft.tex": "\\documentclass{book}\\begin{document}",
      "refs-of-mine.bib": "@comment{x}\n@string{a = {b}}\n@article{a,}\n  @Book(b,)\n",
      "pdf/new/other.bib": "@article{z,}",
      "pdf/a.pdf": "",
      "pdf/new/B.PDF": "",
      ".git/hidden.pdf": "",
      "build/thesis.pdf": "",
    },
    async (root) =>
      assert.deepEqual(await lookAtFolder(root), {
        manuscript: "thesis.tex",
        bibliographies: [{ path: "refs-of-mine.bib", references: 2 }],
        pdfs: 2,
      }),
  ));

test("the document is the one that begins, also when its class is in a file of settings", () =>
  withFolder(
    {
      "a-settings.tex": "\\documentclass{report}",
      "report.tex": "\\input{a-settings}\\begin{document}\\input{one}\\end{document}",
      "one.tex": "\\chapter{One}",
    },
    async (root) => assert.equal((await lookAtFolder(root)).manuscript, "report.tex"),
  ));

test("a folder with no document still says its references, and an empty one says nothing", async () => {
  await withFolder({ "a/list.bib": "@book{x,}", "a/b/deeper.bib": "@book{y,}" }, async (root) =>
    assert.deepEqual(await lookAtFolder(root), {
      bibliographies: [{ path: "a/list.bib", references: 1 }],
      pdfs: 0,
    }),
  );
  await withFolder({}, async (root) =>
    assert.deepEqual(await lookAtFolder(root), { bibliographies: [], pdfs: 0 }),
  );
});
