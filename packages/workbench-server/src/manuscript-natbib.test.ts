/**
 * natbib and biblatex over the generated refs.bib, with the real tools of this computer (M2 of v1-close, item 4).
 * Each case is skipped where its package is not installed (`kpsewhich`).
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  build,
  dir,
  have,
  keepPassage,
  keyOf,
  skip as noLatex,
  PAPER,
  textOf,
  withTools,
} from "./kq-test-support.js";

const installed = (file: string) =>
  have("kpsewhich") &&
  (spawnSync("kpsewhich", [file], { encoding: "utf8" }).stdout ?? "").trim() !== "";
const skipNatbib =
  noLatex ??
  (have("bibtex") && installed("natbib.sty") ? undefined : "natbib or bibtex is not installed");
const skipBiblatex =
  noLatex ??
  (have("bibtex") && installed("biblatex.sty") ? undefined : "biblatex is not installed");

test(
  "natbib with plainnat: \\citep, \\citet and \\kqcite[note] over the generated refs.bib",
  { skip: skipNatbib },
  () =>
    withTools(async (h) => {
      const key = await keyOf(h, "thesis:S-0001");
      keepPassage(h, { id: "R-3c4d5e6f", page: 7 });
      writeFileSync(
        join(dir(h), "main.tex"),
        PAPER(
          "A \\citep{adaptive}. B \\citet{adaptive}. C \\kqcite[Fig.~3]{R-3c4d5e6f}. D \\kqcite{R-3c4d5e6f}.\n\\bibliographystyle{plainnat}\n\\bibliography{refs}",
          "\\usepackage{natbib}\n",
        ),
      );
      const result = await build(h);
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      assert.equal(result.unresolvedReferences, undefined, JSON.stringify(result));
      assert.deepEqual(
        result.steps?.map((step) => step.tool),
        ["pdflatex", "bibtex", "pdflatex", "pdflatex"],
      );
      assert.match(
        readFileSync(join(dir(h), "refs.bib"), "utf8"),
        new RegExp(`@article\\{${key},`),
      );
      const text = await textOf(join(dir(h), "main.pdf"));
      assert.doesNotMatch(text, /\?\?|\(\?\)/);
      // natbib's default is author-year in square brackets; its \cite is \citep's, so \kqcite reads as a parenthetical one.
      assert.match(text, /A \[Lovelace, 2019\]\./);
      assert.match(text, /B Lovelace \[2019\]\./);
      assert.match(text, /C \[Lovelace, 2019, Fig\. 3\]\./);
      assert.match(text, /D \[Lovelace, 2019, p\. 7\]\./);
    }),
);

test(
  "biblatex with backend=bibtex: \\addbibresource, \\parencite and \\printbibliography",
  { skip: skipBiblatex },
  () =>
    withTools(async (h) => {
      writeFileSync(
        join(dir(h), "main.tex"),
        PAPER(
          "As shown by \\parencite{adaptive}.\n\\printbibliography",
          "\\usepackage[backend=bibtex]{biblatex}\n\\addbibresource{refs.bib}\n",
        ),
      );
      const result = await build(h);
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      const text = await textOf(join(dir(h), "main.pdf"));
      assert.match(text, /As shown by \[1\]/);
      assert.match(text, /Lovelace/);
    }),
);

test(
  "biblatex with the default backend and no biber: the build fails and names biber",
  { skip: skipBiblatex },
  () =>
    withTools(async (h) => {
      writeFileSync(
        join(dir(h), "main.tex"),
        PAPER(
          "As shown by \\parencite{adaptive}.\n\\printbibliography",
          "\\usepackage{biblatex}\n\\addbibresource{refs.bib}\n",
        ),
      );
      const result = await build(h);
      if (have("biber")) return assert.equal(result.status, "built", JSON.stringify(result));
      assert.equal(result.status, "failed", JSON.stringify(result));
      if (result.status !== "failed") return;
      assert.match(result.reason, /biber/);
    }),
);
