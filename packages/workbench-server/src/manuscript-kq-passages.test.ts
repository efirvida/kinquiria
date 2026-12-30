/**
 * Source passages from the project's references, built with the real `pdflatex` and `bibtex` of this computer (ADR-0068,
 * M4f). Skipped where they are not on `PATH`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  build,
  dir,
  have,
  keepFigure,
  keepPassage,
  keyOf,
  skip as noLatex,
  PAPER,
  textOf,
  withTools,
} from "./kq-test-support.js";

const skip = noLatex ?? (have("bibtex") ? undefined : "bibtex is not on PATH");
const BIB = "\n\\bibliographystyle{plain}\n\\bibliography{refs}";

test(
  "a passage reference cites its source by the project's key with the page: the source reaches refs.bib without its key being typed",
  { skip },
  () =>
    withTools(async (h) => {
      const key = await keyOf(h, "thesis:S-0001");
      keepPassage(h, { id: "R-3c4d5e6f", page: 7 });
      writeFileSync(
        join(dir(h), "main.tex"),
        PAPER(`The exponent is given by \\kqcite{R-3c4d5e6f}.${BIB}`),
      );
      const result = await build(h);
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      assert.equal(result.unresolvedReferences, undefined, JSON.stringify(result));
      assert.equal(result.unresolvedCitations, undefined);
      // The first pass has citations undefined, as before BibTeX every first pass has; after the last one none is.
      const last = result.log.slice(result.log.lastIndexOf("==> pdflatex, pass"));
      assert.doesNotMatch(result.log, /Package kq Warning/);
      assert.doesNotMatch(last, /undefined/i);
      assert.match(
        readFileSync(join(dir(h), "refs.bib"), "utf8"),
        new RegExp(`@article\\{${key},`),
      );
      const text = await textOf(join(dir(h), "main.pdf"));
      assert.match(text, /The exponent is given by \[1, p\. 7\]\./);
      assert.match(text, /\[1\] Ada Lovelace\. Adaptive mesh refinement for wave propagation/);
      assert.match(
        readFileSync(join(dir(h), "kq-generated", "references.tex"), "utf8"),
        /\\@namedef\{kq@cite@R-3c4d5e6f\}#1\{\\kq@cite\{#1\}\{p\.~7\}\{adaptive\}\}/,
      );
    }),
);

test(
  "the macro's optional argument replaces the locator's page; a passage with no page cites the source alone; two passages of one source are one entry",
  { skip },
  () =>
    withTools(async (h) => {
      keepPassage(h, { id: "R-00000001", page: 7 });
      keepPassage(h, { id: "R-00000002", line: 12 });
      writeFileSync(
        join(dir(h), "main.tex"),
        PAPER(
          `A \\kqcite[Fig.~3]{R-00000001}, B \\kqcite{R-00000002}, C \\kqcite{R-00000001}, D \\cite{adaptive}.${BIB}`,
        ),
      );
      const result = await build(h);
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      assert.equal(result.unresolvedReferences, undefined, JSON.stringify(result));
      const text = await textOf(join(dir(h), "main.pdf"));
      assert.match(text, /A \[1, Fig\. 3\], B \[1\], C \[1, p\. 7\], D \[1\]\./);
      const bib = readFileSync(join(dir(h), "refs.bib"), "utf8");
      assert.equal(bib.match(/@article\{adaptive,/g)?.length, 1);
    }),
);

test(
  "a passage whose source is gone from the libraries, a passage of a project file and a reference of another type each give the mark with their reason",
  { skip },
  () =>
    withTools(async (h) => {
      keepPassage(h, { id: "R-00000001", source: "thesis:S-9999", page: 2 });
      keepPassage(h, { id: "R-00000002", file: "notes/draft.pdf", page: 2 });
      keepFigure(h, { id: "R-00000003" });
      writeFileSync(
        join(dir(h), "main.tex"),
        PAPER("\\kqcite{R-00000001}\n\n\\kqcite{R-00000002}\n\n\\kqcite{R-00000003}"),
      );
      const result = await build(h);
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      assert.deepEqual(
        result.unresolvedReferences?.map((u) => [u.id, u.macro, u.reason]),
        [
          ["R-00000001", "kqcite", "the source of the passage is not in the project's libraries"],
          [
            "R-00000002",
            "kqcite",
            "a passage of a project file has no citation key: its words can go in as a note",
          ],
          ["R-00000003", "kqcite", "this reference is a figure, not a source passage"],
        ],
      );
      const text = await textOf(join(dir(h), "main.pdf"));
      assert.match(
        text,
        /\?\? R-00000001: the source of the passage is not in the project.s libraries/,
      );
      assert.match(result.log, /Package kq Warning: R-00000002: a passage of a project file/);
    }),
);

test(
  "a passage with an unknown id is unknown, and a manuscript with no \\kqcite writes no extra entry",
  { skip },
  () =>
    withTools(async (h) => {
      writeFileSync(join(dir(h), "main.tex"), PAPER("\\kqcite{R-00000000}"));
      const result = await build(h);
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      assert.equal(result.unresolvedReferences?.[0]?.reason, "unknown reference");
      assert.ok(
        !existsSync(join(dir(h), "refs.bib")),
        "nothing was cited, so no bibliography is written",
      );
    }),
);

test(
  "the passage builds with xelatex too",
  { skip: skip ?? (have("xelatex") ? undefined : "xelatex is not on PATH") },
  () =>
    withTools(async (h) => {
      keepPassage(h, { id: "R-3c4d5e6f", page: 7 });
      writeFileSync(join(dir(h), "main.tex"), PAPER(`See \\kqcite{R-3c4d5e6f}.${BIB}`));
      const result = await build(h, "xelatex");
      assert.equal(result.status, "built", JSON.stringify(result));
      assert.match(await textOf(join(dir(h), "main.pdf")), /See \[1, p\. 7\]\./);
    }),
);
