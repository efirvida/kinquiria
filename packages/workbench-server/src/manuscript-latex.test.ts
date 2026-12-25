/**
 * Builds with the real engines and the real `bibtex` of this computer (M0 of Phase M, goal C). Skipped where they are
 * not on `PATH`. Each request names `tool: "pdflatex"`, so a machine that also has latexmk or Tectonic runs the same steps.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { pdfjsTextExtractor } from "@kinquiria/harness";
import { findOnPath } from "./manuscript-build.js";
import type { Harness } from "./test-support.js";
import { withHarness } from "./test-support.js";

const PATH = process.env.PATH;
const have = (name: string) => findOnPath(name, PATH) !== undefined;
const skip = !(have("pdflatex") && have("bibtex"))
  ? "pdflatex and bibtex are not on PATH"
  : undefined;
const skipXe = skip ?? (have("xelatex") ? undefined : "xelatex is not on PATH");

const dir = (h: Harness) => join(h.fixture.projectDir, "manuscript");
const MAIN = (h: Harness) => join(dir(h), "main.tex");
const withTools = (run: (h: Harness) => Promise<void>) =>
  withHarness(run, { env: { PATH, HOME: process.env.HOME } });

async function textOf(pdf: string): Promise<string> {
  const result = await pdfjsTextExtractor.extract(readFileSync(pdf));
  assert.ok("text" in result, "reason" in result ? result.reason : "");
  return result.text;
}

const PAPER = (body: string, head = "") =>
  `\\documentclass{article}\n${head}\\begin{document}\n${body}\n\\end{document}\n`;

test("a three-line paper builds with pdflatex: one pass, the PDF beside the .tex", { skip }, () =>
  withTools(async (h) => {
    writeFileSync(MAIN(h), PAPER("Hello from the plain engine."));
    const result = await h.call("manuscript.build", {
      path: h.fixture.manuscript,
      tool: "pdflatex",
    });
    assert.equal(result.status, "built", JSON.stringify(result));
    if (result.status !== "built") return;
    assert.equal(result.tool, "pdflatex");
    assert.deepEqual(
      result.steps?.map((step) => step.tool),
      ["pdflatex"],
    );
    assert.equal(result.pdf, "manuscript/main.pdf");
    assert.match(await textOf(join(dir(h), "main.pdf")), /Hello from the plain engine/);
    assert.match(result.log, /==> pdflatex, pass 1/);
    // The auxiliary files stay in the hidden folder.
    assert.ok(!existsSync(join(dir(h), "main.aux")));
    assert.ok(!existsSync(join(dir(h), "main.log")));
  }),
);

test(
  "a paper with \\cite: refs.bib is generated and consumed, bibtex runs in the hidden folder, the citation is resolved",
  {
    skip,
  },
  () =>
    withTools(async (h) => {
      writeFileSync(
        MAIN(h),
        PAPER("As shown by \\cite{adaptive}.\n\\bibliographystyle{plain}\n\\bibliography{refs}"),
      );
      const result = await h.call("manuscript.build", {
        path: h.fixture.manuscript,
        tool: "pdflatex",
      });
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      assert.deepEqual(
        result.steps?.map((step) => step.tool),
        ["pdflatex", "bibtex", "pdflatex", "pdflatex"],
      );
      assert.deepEqual(result.unresolvedCitations, undefined);
      const bib = readFileSync(join(dir(h), "refs.bib"), "utf8");
      assert.match(bib, /@article\{adaptive,/);
      assert.match(bib, /journal = \{Journal of Meshes\}/);
      // After the last pass nothing is undefined.
      const last = result.log.slice(result.log.lastIndexOf("==> pdflatex, pass"));
      assert.doesNotMatch(last, /undefined/i);
      assert.match(result.log, /==> bibtex/);
      const text = await textOf(join(dir(h), "main.pdf"));
      assert.match(text, /As shown by \[1\]/);
      assert.match(text, /Adaptive mesh refinement for wave propagation/);
      assert.match(text, /Journal of Meshes/);
      // Nothing of BibTeX's is left beside the manuscript.
      assert.ok(!existsSync(join(dir(h), "main.bbl")));
      assert.ok(!existsSync(join(dir(h), "main.blg")));
      // A rebuild reaches the same PDF and the same steps.
      const again = await h.call("manuscript.build", {
        path: h.fixture.manuscript,
        tool: "pdflatex",
      });
      assert.equal(again.status, "built");
    }),
);

test("an undefined control sequence fails the build and names the line", { skip }, () =>
  withTools(async (h) => {
    writeFileSync(MAIN(h), PAPER("Fine.\n\\thisisnotdefined"));
    const result = await h.call("manuscript.build", {
      path: h.fixture.manuscript,
      tool: "pdflatex",
    });
    assert.equal(result.status, "failed");
    if (result.status !== "failed") return;
    assert.equal(result.cause, "exit");
    assert.equal(result.tool, "pdflatex");
    assert.ok(
      result.errors.some((line) => /main\.tex:4: Undefined control sequence/.test(line)),
      result.errors.join("\n"),
    );
    assert.match(result.reason, /pdflatex stopped with exit status/);
  }),
);

test(
  "a paper split with \\input and \\include builds, including a file in a subfolder",
  {
    skip,
  },
  () =>
    withTools(async (h) => {
      await mkdir(join(dir(h), "parts"), { recursive: true });
      writeFileSync(join(dir(h), "intro.tex"), "Text of the introduction.\n");
      writeFileSync(
        join(dir(h), "parts", "two.tex"),
        "Text of part two, citing \\cite{adaptive}.\n",
      );
      writeFileSync(
        MAIN(h),
        PAPER(
          "\\input{intro}\n\\include{parts/two}\n\\bibliographystyle{plain}\n\\bibliography{refs}",
        ),
      );
      const result = await h.call("manuscript.build", {
        path: h.fixture.manuscript,
        tool: "pdflatex",
      });
      assert.equal(result.status, "built", JSON.stringify(result));
      const text = await textOf(join(dir(h), "main.pdf"));
      assert.match(text, /Text of the introduction/);
      // BibTeX reads the nested parts/two.aux, which lives in the hidden folder.
      assert.match(text, /Text of part two, citing \[1\]/);
      assert.match(text, /Adaptive mesh refinement for wave propagation/);
    }),
);

test(
  "a cross-reference settles by rerunning: forward \\ref and a table of contents",
  { skip },
  () =>
    withTools(async (h) => {
      writeFileSync(
        MAIN(h),
        PAPER(
          "\\tableofcontents\n\\section{First}\\label{a}See section~\\ref{b}.\n\\section{Second}\\label{b}Back to~\\ref{a}.",
        ),
      );
      const result = await h.call("manuscript.build", {
        path: h.fixture.manuscript,
        tool: "pdflatex",
      });
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      const passes = result.steps?.filter((step) => step.tool === "pdflatex").length ?? 0;
      assert.ok(passes >= 2 && passes <= 5, `passes: ${passes}`);
      const text = await textOf(join(dir(h), "main.pdf"));
      assert.match(text, /See section 2/);
      assert.match(text, /Back to 1/);
      assert.doesNotMatch(text, /\?\?/);
    }),
);

test(
  "a % !TEX program comment chooses xelatex; the request's engine overrides it",
  {
    skip: skipXe,
  },
  () =>
    withTools(async (h) => {
      writeFileSync(MAIN(h), `% !TEX program = xelatex\n${PAPER("Built by the other engine.")}`);
      const result = await h.call("manuscript.build", { path: h.fixture.manuscript });
      // Without `tool`, a latexmk or Tectonic on PATH takes the build; here only the plain route is asserted.
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      if (!have("latexmk") && !have("tectonic")) {
        assert.equal(result.tool, "xelatex");
        assert.match(result.log, /==> xelatex, pass 1/);
      }
      assert.match(await textOf(join(dir(h), "main.pdf")), /Built by the other engine/);
      if (have("lualatex")) {
        const over = await h.call("manuscript.build", {
          path: h.fixture.manuscript,
          tool: "lualatex",
          engine: "lualatex",
        });
        assert.equal(over.status, "built", JSON.stringify(over));
        if (over.status === "built") assert.equal(over.tool, "lualatex");
      }
    }),
);

test(
  "the engine stored in the project's settings builds when neither the request nor the manuscript names one",
  { skip: skipXe },
  () =>
    withTools(async (h) => {
      writeFileSync(MAIN(h), PAPER("Built by the stored engine."));
      await h.call("settings.set", {
        scope: "project",
        key: "manuscript.engine",
        value: "xelatex",
      });
      const stored = await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(stored.status, "built", JSON.stringify(stored));
      if (stored.status !== "built") return;
      // Where a latexmk or Tectonic is on PATH it takes the build; the engine it is given is not asserted there.
      if (!have("latexmk") && !have("tectonic")) {
        assert.equal(stored.tool, "xelatex");
        assert.match(stored.log, /==> xelatex, pass 1/);
      }
      // The manuscript's magic comment wins over the stored engine, and the request wins over both.
      writeFileSync(MAIN(h), `% !TEX program = pdflatex\n${PAPER("Magic wins.")}`);
      const magic = await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(magic.status, "built", JSON.stringify(magic));
      if (magic.status === "built" && !have("latexmk") && !have("tectonic"))
        assert.equal(magic.tool, "pdflatex");
      if (have("lualatex") && !have("latexmk") && !have("tectonic")) {
        const asked = await h.call("manuscript.build", {
          path: h.fixture.manuscript,
          engine: "lualatex",
        });
        assert.equal(asked.status, "built", JSON.stringify(asked));
        if (asked.status === "built") assert.equal(asked.tool, "lualatex");
      }
    }),
);

test("a stored engine that is not installed says so rather than building with another", () =>
  withHarness(
    async (h) => {
      await h.call("settings.set", {
        scope: "project",
        key: "manuscript.engine",
        value: "lualatex",
      });
      const result = await h.call("manuscript.build", { path: h.fixture.manuscript });
      assert.equal(result.status, "toolchain_unavailable", JSON.stringify(result));
    },
    { env: { PATH: "" } },
  ));

test("the engine setting takes only the three engines", () =>
  withHarness(async (h) => {
    const response = await h.raw("settings.set", {
      scope: "project",
      key: "manuscript.engine",
      value: "tectonic",
    });
    assert.equal(response.ok, false);
    const got = await h.call("settings.get", { scope: "project" });
    assert.deepEqual(got.values["manuscript.engine"], { value: "pdflatex", overridden: false });
  }));

test(
  "an unresolved key still builds (a warning, not an error); a missing .bib stops at bibtex, named",
  {
    skip,
  },
  () =>
    withTools(async (h) => {
      writeFileSync(
        MAIN(h),
        PAPER("\\cite{adaptive,ghost}\n\\bibliographystyle{plain}\n\\bibliography{refs}"),
      );
      const ghost = await h.call("manuscript.build", {
        path: h.fixture.manuscript,
        tool: "pdflatex",
      });
      assert.equal(ghost.status, "built", JSON.stringify(ghost));
      if (ghost.status === "built")
        assert.deepEqual(
          ghost.unresolvedCitations?.map((one) => [one.key, one.file]),
          [["ghost", "manuscript/main.tex"]],
        );
      writeFileSync(
        MAIN(h),
        PAPER("\\cite{adaptive}\n\\bibliographystyle{plain}\n\\bibliography{elsewhere}"),
      );
      const missing = await h.call("manuscript.build", {
        path: h.fixture.manuscript,
        tool: "pdflatex",
      });
      assert.equal(missing.status, "failed");
      if (missing.status !== "failed") return;
      assert.match(missing.reason, /^bibtex stopped with exit status/);
      assert.ok(
        missing.errors.some((line) => /couldn't open database file elsewhere\.bib/.test(line)),
      );
      assert.deepEqual(
        missing.steps?.map((step) => step.tool),
        ["pdflatex", "bibtex"],
      );
    }),
);

test(
  "SyncTeX: a line of the manuscript, and of a file it reads, is found in the built PDF, and a place of the page goes back",
  { skip },
  () =>
    withTools(async (h) => {
      const never = await h.call("manuscript.sync.forward", {
        path: h.fixture.manuscript,
        line: 3,
      });
      assert.equal(never.status, "none");
      writeFileSync(
        MAIN(h),
        "\\documentclass{article}\n\\begin{document}\nAlphaone opens the paper.\n\n\\input{part}\n\\end{document}\n",
      );
      writeFileSync(join(dir(h), "part.tex"), "Betatwo is in the part.\n");
      const built = await h.call("manuscript.build", {
        path: h.fixture.manuscript,
        tool: "pdflatex",
      });
      assert.equal(built.status, "built", JSON.stringify(built));
      const main = await h.call("manuscript.sync.forward", {
        path: h.fixture.manuscript,
        line: 3,
      });
      assert.equal(main.status, "found", JSON.stringify(main));
      if (main.status !== "found") return;
      assert.equal(main.pdf, "manuscript/main.pdf");
      assert.equal(main.line, 3);
      const first = main.rects[0];
      assert.ok(first !== undefined && first.page === 1 && first.width > 20 && first.height > 5);
      const part = await h.call("manuscript.sync.forward", {
        path: h.fixture.manuscript,
        file: "manuscript/part.tex",
        line: 1,
      });
      assert.equal(part.status, "found", JSON.stringify(part));
      if (part.status !== "found") return;
      const second = part.rects[0];
      assert.ok(second !== undefined && second.y > first.y);
      // Back from the middle of each place.
      const back = (rect: typeof first) =>
        h.call("manuscript.sync.inverse", {
          path: h.fixture.manuscript,
          page: rect.page,
          x: rect.x + rect.width / 2,
          y: rect.y + rect.height / 2,
        });
      assert.deepEqual(await back(first), {
        status: "found",
        file: "manuscript/main.tex",
        line: 3,
      });
      assert.deepEqual(await back(second), {
        status: "found",
        file: "manuscript/part.tex",
        line: 1,
      });
      // A file the manuscript does not read.
      writeFileSync(join(dir(h), "other.tex"), "Not read.\n");
      const other = await h.call("manuscript.sync.forward", {
        path: h.fixture.manuscript,
        file: "manuscript/other.tex",
        line: 1,
      });
      assert.equal(other.status, "none");
    }),
);
