/**
 * Whether the PDF is of what the project keeps now (`manuscript.outdated`, ADR-0068): the build prints the records, so a
 * record that changes makes the PDF another one with the same text. Built with the real `pdflatex` of this computer.
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { build, dir, keepTable, keyOf, PAPER, skip, withTools } from "./kq-test-support.js";

test(
  "a build is of now until a source of the library or a kept result changes, and again after the next one",
  { skip },
  () =>
    withTools(async (h) => {
      const path = h.fixture.manuscript;
      const key = await keyOf(h, "thesis:S-0001");
      keepTable(h, { id: "R-6a2fd1b8", file: "fit.csv", title: "The fit", csv: "a,b\n1,2\n" });
      writeFileSync(
        join(dir(h), "main.tex"),
        PAPER(
          `As shown~\\cite{${key}}.\n\\begin{table}\\kqtable{R-6a2fd1b8}\\caption{\\kqcaption{R-6a2fd1b8}}\\end{table}\n\\bibliographystyle{plain}\\bibliography{refs}`,
        ),
      );
      // Before any build the generated files are not there: a build would write them.
      assert.equal((await h.call("manuscript.outdated", { path })).changed, true);
      assert.equal((await build(h)).status, "built");
      assert.deepEqual(await h.call("manuscript.outdated", { path }), { changed: false });

      // A source that the text cites is corrected in the library.
      await h.call("library.source.edit", {
        qualifiedRef: "thesis:S-0001",
        fields: { title: "Another title altogether" },
      });
      const bib = readFileSync(join(dir(h), "refs.bib"), "utf8");
      const first = await h.call("manuscript.outdated", { path });
      assert.equal(first.changed, true);
      // Asking writes nothing, and the same state is named the same.
      assert.equal(readFileSync(join(dir(h), "refs.bib"), "utf8"), bib);
      assert.deepEqual(await h.call("manuscript.outdated", { path }), first);
      assert.equal((await build(h)).status, "built");
      assert.match(readFileSync(join(dir(h), "refs.bib"), "utf8"), /Another title altogether/);
      assert.deepEqual(await h.call("manuscript.outdated", { path }), { changed: false });

      // The title of a kept table, which the caption prints, is written again.
      keepTable(h, {
        id: "R-6a2fd1b8",
        file: "fit.csv",
        title: "The fit, again",
        csv: "a,b\n1,2\n",
      });
      const second = await h.call("manuscript.outdated", { path });
      assert.equal(second.changed, true);
      assert.notEqual(second.state, first.state);
    }),
);
