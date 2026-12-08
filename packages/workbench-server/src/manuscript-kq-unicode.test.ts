/**
 * Characters the document's font encoding cannot print, in text the preprocessor generates (M2 of v1-close, item 2).
 * Real builds. Under `pdflatex` the generated text must never be the reason the build fails; under `xelatex` the text is
 * written as it is.
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { admit, run } from "./kq-test-ledger.js";
import {
  build,
  dir,
  have,
  keepTable,
  PAPER,
  skip,
  TABLE_PAPER,
  textOf,
  withTools,
} from "./kq-test-support.js";
import type { Harness } from "./test-support.js";

const CSV = ["name,value", "σ-stress,→ 5", "café,😀", "ש,ü", ""].join("\n");
const rootOf = async (h: Harness): Promise<string> => {
  const first = (await h.call("library.libraries", {})).path.find((x) => x.root !== undefined);
  assert.ok(first?.root, "a library with a root");
  return first.root;
};

test(
  "pdflatex: σ, an emoji and a Hebrew letter in a table cell and a caption do not stop the build; each is printed as its code point and reported",
  { skip },
  () =>
    withTools(async (h) => {
      keepTable(h, { id: "R-2b3c4d5e", csv: CSV, title: "Stress σ" });
      // The list of tables carries the caption through a moving argument: the placeholder must survive it.
      writeFileSync(
        join(dir(h), "main.tex"),
        TABLE_PAPER("R-2b3c4d5e").replace("Results.", "\\listoftables\nResults."),
      );
      const result = await build(h, "pdflatex");
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      const said = result.unresolvedReferences ?? [];
      assert.ok(said.length >= 1, JSON.stringify(result));
      const reasons = said.map((one) => one.reason).join("\n");
      for (const want of ["σ", "U+03C3", "U+1F600", "U+05E9", "XeLaTeX", "LuaLaTeX"])
        assert.ok(reasons.includes(want), `${want} is in: ${reasons}`);
      // What LaTeX prints, accented Latin and the arrow, is not reported.
      for (const fine of ["U+00E9", "U+00FC", "U+2192"])
        assert.ok(!reasons.includes(fine), `${fine} is not in: ${reasons}`);
      const text = await textOf(join(dir(h), "main.pdf"));
      for (const part of ["U+03C3", "U+1F600", "U+05E9", "5"])
        assert.ok(text.includes(part), `${part} is in: ${text}`);
      assert.match(text, /caf(´e|é)/);
      // In the table and in the list of tables.
      assert.ok(text.split("U+03C3").length >= 4, text);
      assert.match(text, /→/);
    }),
);

test(
  "pdflatex: a ledger value with a character it cannot print builds, printed as its code point",
  { skip },
  () =>
    withTools(async (h) => {
      await admit(await rootOf(h), [run("R-0001", { label: "σ = 3" })]);
      writeFileSync(join(dir(h), "main.tex"), PAPER("Value: \\kqvalue{R-0001/result.label}."));
      const result = await build(h, "pdflatex");
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      assert.match(
        (result.unresolvedReferences ?? []).map((one) => one.reason).join("\n"),
        /U\+03C3/,
      );
      assert.match(await textOf(join(dir(h), "main.pdf")), /U\+03C3 = 3/);
    }),
);

test(
  "xelatex: the characters are written as they are, and nothing is reported",
  { skip: skip ?? (have("xelatex") ? undefined : "xelatex is not on PATH") },
  () =>
    withTools(async (h) => {
      keepTable(h, { id: "R-2b3c4d5e", csv: CSV, title: "Stress σ" });
      writeFileSync(join(dir(h), "main.tex"), TABLE_PAPER("R-2b3c4d5e"));
      const result = await build(h, "xelatex");
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      assert.equal(result.unresolvedReferences, undefined, JSON.stringify(result));
      const file = readFileSync(join(dir(h), "kq-generated", "tables", "R-2b3c4d5e.tex"), "utf8");
      for (const kept of ["σ-stress", "→ 5", "😀", "ש"]) assert.ok(file.includes(kept), kept);
    }),
);

test("the probe: accented Latin, an arrow and a euro sign print under pdflatex; Greek, an emoji, Hebrew, a minus and a combining mark do not", {
  skip,
}, async () => {
  const { pdflatexProbe } = await import("./latex-printable.js");
  const { systemToolchain } = await import("./manuscript-build.js");
  const env = { PATH: process.env.PATH, HOME: process.env.HOME };
  const probe = pdflatexProbe({ toolchain: systemToolchain(env), env });
  const chars = [
    "é",
    "ü",
    "ł",
    "ß",
    "ø",
    "→",
    "€",
    "–",
    "“",
    "σ",
    "α",
    "≤",
    "−",
    "😀",
    "ש",
    "\u0301",
    "\u200b",
  ];
  const bad = await probe.unprintable(chars);
  assert.deepEqual(
    chars.filter((char) => !bad.has(char)),
    ["é", "ü", "ł", "ß", "ø", "→", "€", "–", "“"],
  );
  // Asked again, answered from memory, the same.
  assert.deepEqual(await probe.unprintable(chars), bad);
});

test("with no pdflatex to ask, only the Latin-1 letters stand as printable", async () => {
  const { pdflatexProbe } = await import("./latex-printable.js");
  const probe = pdflatexProbe({
    toolchain: {
      find: () => undefined,
      run: async () => ({
        exit: null,
        timedOut: false,
        cancelled: false,
        log: "",
        logTruncated: false,
      }),
    },
    env: {},
  });
  const bad = await probe.unprintable(["é", "ü", "→", "σ", "×", "😀"]);
  assert.deepEqual([...bad].sort(), ["×", "→", "σ", "😀"].sort());
});
