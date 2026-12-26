import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { crc32 } from "node:zlib";
import { fixturePdf } from "./fixture.js";
import type { FlatManuscript } from "./flat-manuscript.js";
import { FAKE_DOCUMENT, fakePandoc } from "./pandoc-fake.js";
import {
  atItsSize,
  citesByNumber,
  makeWord,
  pandocAt,
  type RunPandoc,
  textForWord,
  withAuthorsNamed,
} from "./word-manuscript.js";

const doc = (body: string, head = "") =>
  `\\documentclass{article}\n${head}\\begin{document}\n${body}\n\\end{document}\n`;
const flat = (tex: string, files: FlatManuscript["files"] = []): FlatManuscript => ({
  tex,
  files,
  missing: [],
});
const DOCX = Buffer.from(FAKE_DOCUMENT, "latin1");
/** Runs nothing, and keeps what it was asked and what the folder had. */
function watched(said = "", exit = 0) {
  const seen = { asked: [] as readonly string[], tex: "", folder: "" };
  const run: RunPandoc = async (folder, asked) => {
    Object.assign(seen, { asked, folder, tex: readFileSync(join(folder, "main.tex"), "utf8") });
    if (exit === 0) writeFileSync(join(folder, "made.docx"), DOCX);
    return { exit, said };
  };
  return { seen, run };
}

describe("a manuscript as a Word document", () => {
  it("is written by the program in a folder that is gone afterwards", async () => {
    const program = join(mkdtempSync(join(tmpdir(), "wb-pandoc-")), "pandoc.wasm");
    writeFileSync(program, fakePandoc());
    const made = await makeWord({
      flat: flat(doc("Text.")),
      name: "main.tex",
      run: pandocAt(program),
    });
    assert.deepEqual(made.file, DOCX);
    assert.deepEqual(made.missing, []);
  });

  it("cannot write outside its folder", async () => {
    const root = mkdtempSync(join(tmpdir(), "wb-pandoc-"));
    const program = join(root, "pandoc.wasm");
    writeFileSync(program, fakePandoc("../out.docx"));
    const folder = mkdtempSync(join(root, "in-"));
    await pandocAt(program)(folder, []);
    assert.equal(existsSync(join(root, "out.docx")), false);
  });

  it("is stopped when it takes too long", async () => {
    const program = join(mkdtempSync(join(tmpdir(), "wb-pandoc-")), "pandoc.wasm");
    writeFileSync(program, fakePandoc());
    assert.equal((await pandocAt(program, 1)(tmpdir(), [])).exit, null);
  });

  it("draws a figure in PDF as a picture, and names the ones it cannot", async () => {
    const { seen, run } = watched();
    const made = await makeWord({
      flat: flat(
        doc(
          "\\includegraphics[width=.5\\linewidth]{plot.pdf}\\includegraphics{a_b.eps}\\includegraphics{x.png}",
        ),
        [
          { name: "plot.pdf", bytes: fixturePdf("One page") },
          { name: "a_b.eps", bytes: "%!PS" },
          { name: "x.png", bytes: "png" },
          { name: "own.sty", bytes: "" },
        ],
      ),
      name: "main.tex",
      run,
    });
    assert.match(seen.tex, /\\includegraphics\[width=\.5\\linewidth\]\{plot-pdf\.png\}/);
    assert.match(seen.tex, /\[\\texttt\{a\\_b\.eps\}\]\\includegraphics\{x\.png\}/);
    assert.deepEqual(made.missing, ["a_b.eps"]);
    assert.equal(existsSync(seen.folder), false);
  });

  it("gives the works apart, by number when the manuscript cites so, with their title in its language", async () => {
    const files = [{ name: "refs.bib", bytes: "@book{a}" }];
    const numbered = watched("[WARNING] Citeproc: citation lost2020 not found\n");
    const made = await makeWord({
      flat: flat(
        doc(
          "\\cite{a}\\bibliographystyle{elsarticle-num}\\bibliography{refs}",
          "\\usepackage[spanish]{babel}\n",
        ),
        files,
      ),
      name: "main.tex",
      model: DOCX,
      run: numbered.run,
    });
    for (const one of [
      "--bibliography=refs.bib",
      "--csl=numbered.csl",
      "reference-section-title=Referencias",
      "--reference-doc=model.docx",
    ])
      assert.ok(numbered.seen.asked.includes(one), one);
    assert.doesNotMatch(numbered.seen.tex, /bibliography/);
    assert.deepEqual(made.missing, ["lost2020"]);
    const named = watched();
    await makeWord({
      flat: flat(doc("\\citep{a}\\bibliographystyle{apalike}\\bibliography{refs}"), files),
      name: "main.tex",
      run: named.run,
    });
    assert.ok(!named.seen.asked.includes("--csl=numbered.csl"));
  });

  it("says what the program could not read, and refuses a model that is not of Word", async () => {
    const said = '[WARNING] x\nError at "main.tex" (line 3, column 1):\nunexpected \\end\n';
    await assert.rejects(
      makeWord({ flat: flat(doc("{")), name: "main.tex", run: watched(said, 64).run }),
      /was not made: Error at "main\.tex" \(line 3, column 1\): unexpected \\end/,
    );
    await assert.rejects(
      makeWord({
        flat: flat(doc("")),
        name: "main.tex",
        run: watched().run,
        model: Buffer.from("%PDF-1.7"),
      }),
      /not a Word document/,
    );
  });
});

describe("the text it is given", () => {
  it("reads no other file, whatever the manuscript names", () => {
    const text = textForWord(
      doc(
        "\\input{/etc/passwd}\\includegraphics{https://example.org/a.png}\\lstinputlisting[language=C]{../x.c}",
      ),
      new Map(),
    );
    assert.equal(text, doc("[\\texttt{https//example.org/a.png}]"));
  });

  it("keeps who is of which institution", () => {
    const text = textForWord(
      "\\begin{document}\\begin{frontmatter}\\author[a]{M. Alvarez\\corref{c}}\\affiliation[a]{organization={Univ A}, city={Madrid}}\\begin{keyword}one \\sep two\\end{keyword}\\end{frontmatter}Text.\\end{document}",
      new Map(),
    );
    assert.match(text, /\\author\[a\]\{M\. Alvarez\\corref\{c\}\\textsuperscript\{a\}\}/);
    assert.match(text, /\\end\{frontmatter\}\n\n\\textsuperscript\{a\}Univ A, Madrid\n\nText\./);
    assert.match(text, /one, two/);
  });

  it("knows a style that cites by number", () => {
    for (const yes of [
      "\\bibliographystyle{IEEEtran}",
      "\\bibliographystyle{plainnat}\\usepackage[numbers,sort]{natbib}",
      "\\usepackage{biblatex}",
      "\\usepackage[style=ieee]{biblatex}",
    ])
      assert.equal(citesByNumber(yes), true, yes);
    for (const no of ["", "\\bibliographystyle{apalike}", "\\usepackage[style=apa]{biblatex}"])
      assert.equal(citesByNumber(no), false, no);
  });

  it("names the authors in a sentence that did, where works are cited by number", () => {
    const bib =
      "@book{a, author={Okonkwo, C. and Selvaggi, M.}}\n@book{b, author={Jan van der Berg}}\n@book{c, author={A, B and C, D and E, F}}";
    assert.equal(
      withAuthorsNamed(
        "\\citet[p.~3]{a} \\textcite{b,c} \\citeauthor{a} \\citet{none} \\citep{a}",
        [bib],
      ),
      "Okonkwo and Selvaggi~\\citep[p.~3]{a} van der Berg~\\citep{b}, A et al.~\\citep{c} Okonkwo and Selvaggi \\citet{none} \\citep{a}",
    );
  });

  it("says how big a picture is on paper", () => {
    const png = Buffer.concat([Buffer.alloc(33, 1), Buffer.from("rest")]);
    const sized = atItsSize(png, 300);
    assert.equal(sized.length, png.length + 21);
    assert.equal(sized.readUInt32BE(41), 11811);
    assert.equal(sized.readUInt32BE(50), crc32(sized.subarray(37, 50)));
    assert.equal(sized.subarray(54).toString(), "rest");
  });
});
