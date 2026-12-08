/**
 * A bibliography command with no citation (M2 of v1-close, item 1): real `pdflatex` and `bibtex` builds. The generated
 * `refs.bib` is written with the mark and no entries when the manuscript names it and none exists; a `refs.bib` the
 * application did not generate is never touched; BibTeX's "I found no \citation commands" is a built document.
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { GENERATED_MARK } from "./bibliography.js";
import { dir, PAPER, skip, textOf, withTools } from "./kq-test-support.js";

const MAIN = (h: Parameters<Parameters<typeof withTools>[0]>[0]) => join(dir(h), "main.tex");
const TAIL = "\\bibliographystyle{plain}\n\\bibliography{refs}";

test(
  "\\bibliography{refs} and no citation: refs.bib is written with the mark and no entries, and the build is built",
  { skip },
  () =>
    withTools(async (h) => {
      writeFileSync(MAIN(h), PAPER(`Nothing is cited here.\n${TAIL}`));
      const result = await h.call("manuscript.build", {
        path: h.fixture.manuscript,
        tool: "pdflatex",
      });
      assert.equal(result.status, "built", JSON.stringify(result));
      assert.equal(readFileSync(join(dir(h), "refs.bib"), "utf8"), `${GENERATED_MARK}\n`);
      assert.match(await textOf(join(dir(h), "main.pdf")), /Nothing is cited here/);
    }),
);

test("the same in a file the manuscript inputs", { skip }, () =>
  withTools(async (h) => {
    writeFileSync(join(dir(h), "back.tex"), `${TAIL}\n`);
    writeFileSync(MAIN(h), PAPER("Nothing is cited here.\n\\input{back}"));
    const result = await h.call("manuscript.build", {
      path: h.fixture.manuscript,
      tool: "pdflatex",
    });
    assert.equal(result.status, "built", JSON.stringify(result));
    assert.equal(readFileSync(join(dir(h), "refs.bib"), "utf8"), `${GENERATED_MARK}\n`);
  }),
);

test(
  "a refs.bib the application did not generate is left alone, and the build with no citation still builds",
  { skip },
  () =>
    withTools(async (h) => {
      const own = "@article{mine, title={Mine}, author={A, B}, year={2020}, journal={J}}\n";
      writeFileSync(join(dir(h), "refs.bib"), own);
      writeFileSync(MAIN(h), PAPER(`Nothing is cited here.\n${TAIL}`));
      const result = await h.call("manuscript.build", {
        path: h.fixture.manuscript,
        tool: "pdflatex",
      });
      assert.equal(result.status, "built", JSON.stringify(result));
      assert.equal(readFileSync(join(dir(h), "refs.bib"), "utf8"), own);
    }),
);

test(
  "BibTeX's 'I found no \\citation commands' is a built document, not a failed one",
  { skip },
  () =>
    withTools(async (h) => {
      // The person's own, empty refs.bib: nothing here is written, so the build meets BibTeX's exit status 2 itself.
      writeFileSync(join(dir(h), "refs.bib"), "% mine\n");
      writeFileSync(MAIN(h), PAPER(`Nothing is cited here.\n${TAIL}`));
      const result = await h.call("manuscript.build", {
        path: h.fixture.manuscript,
        tool: "pdflatex",
      });
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      assert.ok(result.steps?.some((step) => step.tool === "bibtex"));
      assert.match(result.log, /I found no \\citation commands/);
    }),
);
