/**
 * One manuscript that uses all five macros (`\kqcite`, `\kqfigure`, `\kqtable`, `\kqcaption`, `\kqvalue`) with the real
 * engines of this computer (ADR-0068, M4d-M4f): `pdflatex` with `bibtex`, `xelatex` with `bibtex`, and, when
 * `KINQUIRIA_TECTONIC_BIN` names a Tectonic (and `KINQUIRIA_TECTONIC_CACHE` its package cache), Tectonic, which fetches
 * packages it does not have from the network. The build must say nothing is unresolved and the log must hold no
 * `Package kq Warning`.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { admit, run } from "./kq-test-ledger.js";
import {
  build,
  dir,
  have,
  keepFigure,
  keepPassage,
  keepTable,
  skip as noLatex,
  PAPER,
  textOf,
  withTools,
} from "./kq-test-support.js";
import type { Harness } from "./test-support.js";
import { withHarness } from "./test-support.js";

const skip = noLatex ?? (have("bibtex") ? undefined : "bibtex is not on PATH");

const BODY = [
  "The exponent is given by \\kqcite{R-3c4d5e6f}, with mean \\kqvalue{R-0001/result.mean} (n = \\kqvalue{R-0001/result.n}).",
  "",
  "\\begin{figure}",
  "\\kqfigure[width=3cm]{R-1a2b3c4d}",
  "\\caption{\\kqcaption{R-1a2b3c4d}}",
  "\\end{figure}",
  "",
  "\\begin{table}",
  "\\kqtable{R-2b3c4d5e}",
  "\\caption{\\kqcaption{R-2b3c4d5e}}",
  "\\end{table}",
  "",
  "\\bibliographystyle{plain}",
  "\\bibliography{refs}",
].join("\n");

async function seed(h: Harness): Promise<void> {
  const root = (await h.call("library.libraries", {})).path.find((x) => x.root !== undefined)?.root;
  assert.ok(root);
  await admit(root, [run("R-0001", { mean: 4.25, n: 12 })]);
  keepFigure(h, { id: "R-1a2b3c4d" });
  keepTable(h, {
    id: "R-2b3c4d5e",
    csv: 'name,mean,note\nM\u00fcller,1.5,50% of a_b\ncaf\u00e9,-2e3,"a, b"\n',
  });
  keepPassage(h, { id: "R-3c4d5e6f", page: 7 });
  writeFileSync(join(dir(h), "main.tex"), PAPER(BODY));
}

function printed(text: string) {
  assert.doesNotMatch(text, /\?\?/);
  assert.match(text, /The exponent is given by \[1, p\. 7\], with mean 4\.25 \(n = 12\)\./);
  assert.match(text, /Figure 1: Fatigue life of the coupons/);
  assert.match(text, /Table 1: Coupon results/);
  assert.ok(text.includes("name") && text.includes("mean") && text.includes("note"), text);
  assert.match(text, /M(¨u|ü)ller/);
  assert.match(text, /\[1\] Ada Lovelace\. Adaptive mesh refinement for wave propagation/);
}

async function checks(h: Harness, result: Awaited<ReturnType<typeof build>>) {
  assert.equal(result.status, "built", JSON.stringify(result));
  if (result.status !== "built") return;
  assert.equal(result.unresolvedReferences, undefined, JSON.stringify(result));
  assert.equal(result.unresolvedCitations, undefined);
  assert.doesNotMatch(result.log, /Package kq Warning/);
  printed(await textOf(join(dir(h), "main.pdf")));
}

test(
  "all five macros together build with pdflatex: nothing unresolved, no kq warning",
  { skip },
  () =>
    withTools(async (h) => {
      await seed(h);
      const result = await build(h, "pdflatex");
      await checks(h, result);
      if (have("pdfimages")) {
        const listing = execFileSync("pdfimages", ["-list", join(dir(h), "main.pdf")], {
          encoding: "utf8",
        });
        assert.equal(listing.trim().split("\n").slice(2).length, 1, listing);
      }
    }),
);

test(
  "all five macros together build with xelatex: nothing unresolved, no kq warning",
  { skip: skip ?? (have("xelatex") ? undefined : "xelatex is not on PATH") },
  () =>
    withTools(async (h) => {
      await seed(h);
      await checks(h, await build(h, "xelatex"));
    }),
);

test(
  "as one .tex in a folder of its own it prints the same, with no macro of the application",
  { skip },
  () =>
    withTools(async (h) => {
      await seed(h);
      const parent = mkdtempSync(join(tmpdir(), "wb-flat-"));
      const made = await h.call("manuscript.flatten", {
        path: h.fixture.manuscript,
        folder: parent,
        comments: false,
        pdf: false,
      });
      assert.deepEqual(made, { folder: "main-journal", files: 3, missing: [] });
      const at = join(parent, made.folder);
      assert.deepEqual(readdirSync(at).sort(), ["R-1a2b3c4d.png", "main.tex", "refs.bib"]);
      const tex = readFileSync(join(at, "main.tex"), "utf8");
      assert.doesNotMatch(tex, /kq|Generated/);
      assert.doesNotMatch(readFileSync(join(at, "refs.bib"), "utf8"), /Generated/);
      for (const [tool, ...args] of [
        ["pdflatex", "-interaction=batchmode", "-halt-on-error", "main.tex"],
        ["bibtex", "main"],
        ["pdflatex", "-interaction=batchmode", "-halt-on-error", "main.tex"],
        ["pdflatex", "-interaction=batchmode", "-halt-on-error", "main.tex"],
      ] as const)
        execFileSync(tool, args, { cwd: at, stdio: "ignore" });
      printed(await textOf(join(at, "main.pdf")));
    }),
);

const BIN = process.env.KINQUIRIA_TECTONIC_BIN;
test("all five macros together build with Tectonic: nothing unresolved, no kq warning", {
  skip:
    BIN === undefined || !existsSync(BIN)
      ? "KINQUIRIA_TECTONIC_BIN is not set to a Tectonic executable"
      : undefined,
}, () => {
  const bin = mkdtempSync(join(tmpdir(), "wb-tectonic-bin-"));
  symlinkSync(BIN as string, join(bin, "tectonic"));
  const cache =
    process.env.KINQUIRIA_TECTONIC_CACHE ?? mkdtempSync(join(tmpdir(), "wb-tectonic-cache-"));
  return withHarness(
    async (h) => {
      await seed(h);
      const result = await h.call("manuscript.build", { path: h.fixture.manuscript });
      if (result.status === "built") assert.equal(result.tool, "tectonic");
      await checks(h, result);
    },
    { env: { PATH: bin, HOME: process.env.HOME, TECTONIC_CACHE_DIR: cache } },
  );
});
