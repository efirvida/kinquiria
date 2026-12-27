import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { Reference } from "@kinquiria/core";
import { texEscape } from "@kinquiria/formats";
import { DEFINITIONS_FILE, KQ_MARK, preprocessReferences, RECORD_FILE } from "./kq-preprocess.js";

const figure = (id: string, title: string): Reference => ({
  id,
  type: "figure",
  created: "2026-12-07T10:00:00Z",
  origin: { by: "person", actor: { id: "human:x" }, project: "p", from: "notebook" },
  title,
  anchor: { artifact: ".kinquiria/kept-outputs/files/a.png", hash: `sha256:${"0".repeat(64)}` },
});

function project() {
  const root = mkdtempSync(join(tmpdir(), "kq-"));
  mkdirSync(join(root, "paper"), { recursive: true });
  mkdirSync(join(root, ".b"), { recursive: true });
  const folder = join(root, "paper");
  const main = join(folder, "main.tex");
  return {
    root,
    folder,
    main,
    put: (rel: string, text: string) => {
      mkdirSync(join(root, rel, ".."), { recursive: true });
      writeFileSync(join(root, rel), text);
    },
    run: (found: Reference[] = []) =>
      preprocessReferences({
        projectDir: root,
        manuscript: main,
        recordDir: join(root, ".b"),
        references: (id) => found.find((r) => r.id === id),
      }),
    done: () => rmSync(root, { recursive: true, force: true }),
  };
}
const DEF = (p: { folder: string }) => join(p.folder, DEFINITIONS_FILE);
const INPUT = "\\input{kq-generated/references}\n";

describe("the definitions file", () => {
  it("is written with the marker, defines each reference used, and prints and warns for an unknown one", async () => {
    const p = project();
    try {
      p.put(
        "paper/main.tex",
        `${INPUT}\n\\kqfigure[width=3cm]{R-00000000}\n\\kqcaption{R-0000000a}`,
      );
      const out = await p.run([figure("R-0000000a", "A 50% plot_a")]);
      const text = readFileSync(DEF(p), "utf8");
      assert.equal(text.split("\n", 1)[0], KQ_MARK);
      assert.match(text, /\\DeclareRobustCommand\\kqfigure/);
      assert.match(
        text,
        /\\@namedef\{kq@fig@R-00000000\}#1\{\\kq@bad\{R-00000000\}\{unknown reference\}\}/,
      );
      assert.match(text, /\\@namedef\{kq@cap@R-0000000a\}#1\{A 50\\% plot\\_a\}/);
      assert.deepEqual(out.unresolved, [
        {
          id: "R-00000000",
          macro: "kqfigure",
          reason: "unknown reference",
          file: "paper/main.tex",
          line: 3,
        },
      ]);
      assert.deepEqual(out.notes, []);
    } finally {
      p.done();
    }
  });

  it("is written only when the content changes", async () => {
    const p = project();
    try {
      p.put("paper/main.tex", `${INPUT}\\kqfigure{R-00000000}`);
      await p.run();
      const first = statSync(DEF(p)).mtimeMs;
      await new Promise((r) => setTimeout(r, 30));
      await p.run();
      assert.equal(statSync(DEF(p)).mtimeMs, first);
      p.put("paper/main.tex", `${INPUT}\\kqfigure{R-00000000}\\kqfigure{R-00000001}`);
      await new Promise((r) => setTimeout(r, 30));
      await p.run();
      assert.notEqual(statSync(DEF(p)).mtimeMs, first);
    } finally {
      p.done();
    }
  });

  it("never replaces a file of that name without the marker, and says so", async () => {
    const p = project();
    try {
      p.put("paper/main.tex", `${INPUT}\\kqfigure{R-00000000}`);
      p.put(`paper/${DEFINITIONS_FILE}`, "% mine\n\\newcommand\\kqfigure[2][]{x}\n");
      const out = await p.run();
      assert.equal(readFileSync(DEF(p), "utf8"), "% mine\n\\newcommand\\kqfigure[2][]{x}\n");
      assert.equal(out.notes.length, 1);
      assert.match(out.notes[0] as string, /did not generate it/);
      assert.equal(existsSync(join(p.root, ".b", RECORD_FILE)), false);
    } finally {
      p.done();
    }
  });

  it("is not written when the manuscript uses no macro and does not input it; written empty when it inputs it", async () => {
    const p = project();
    try {
      p.put("paper/main.tex", "\\cite{a}");
      assert.deepEqual(await p.run(), { unresolved: [], notes: [], plain: new Map() });
      assert.equal(existsSync(join(p.folder, "kq-generated")), false);
      p.put("paper/main.tex", INPUT);
      assert.deepEqual(await p.run(), { unresolved: [], notes: [], plain: new Map() });
      assert.match(readFileSync(DEF(p), "utf8"), /^% Generated/);
    } finally {
      p.done();
    }
  });

  it("a macro without the \\input of the definitions is a note naming the line to add; the file is still written", async () => {
    const p = project();
    try {
      p.put("paper/main.tex", "\\kqfigure{R-00000000}");
      const out = await p.run();
      assert.equal(out.notes.length, 1);
      assert.match(out.notes[0] as string, /\\kqfigure/);
      assert.match(out.notes[0] as string, /\\input\{kq-generated\/references\}/);
      assert.ok(existsSync(DEF(p)));
    } finally {
      p.done();
    }
  });

  it("finds the \\input in a file the manuscript brings in, and ignores uses inside comments and verbatim", async () => {
    const p = project();
    try {
      p.put(
        "paper/main.tex",
        "\\input{preamble}\n% \\kqtable{R-00000001}\n\\kqcaption{R-00000000}",
      );
      p.put("paper/preamble.tex", INPUT);
      const out = await p.run();
      assert.deepEqual(out.notes, []);
      assert.deepEqual(
        out.unresolved.map((u) => u.macro),
        ["kqcaption"],
      );
    } finally {
      p.done();
    }
  });

  it("a macro without an argument is reported with its line", async () => {
    const p = project();
    try {
      p.put("paper/main.tex", `${INPUT}\n\\kqtable`);
      const out = await p.run();
      assert.deepEqual(out.unresolved, [
        {
          id: "",
          macro: "kqtable",
          reason: "the macro has no argument in braces",
          file: "paper/main.tex",
          line: 3,
        },
      ]);
    } finally {
      p.done();
    }
  });

  it("an id that is not a reference id, a reference of another type and a build without the resolvers each say why", async () => {
    const p = project();
    try {
      p.put(
        "paper/main.tex",
        `${INPUT}\\kqfigure{foo}\\kqtable{R-00000001}\\kqvalue{C-004/mean}\\kqcite{R-00000001}`,
      );
      const out = await p.run([figure("R-00000001", "t")]);
      const reasons = Object.fromEntries(out.unresolved.map((u) => [u.macro, u.reason]));
      assert.match(reasons.kqfigure as string, /not a reference id/);
      assert.match(reasons.kqtable as string, /this reference is a figure, not a table/);
      assert.match(reasons.kqvalue as string, /values are not available in this build/);
      assert.match(reasons.kqcite as string, /this reference is a figure, not a source passage/);
    } finally {
      p.done();
    }
  });
});

describe("removal", () => {
  it("removes the definitions a previous build wrote once nothing uses them, but not a changed one, and keeps the person's files", async () => {
    const p = project();
    try {
      p.put("paper/main.tex", `${INPUT}\\kqfigure{R-00000000}`);
      await p.run();
      assert.ok(existsSync(DEF(p)));
      p.put("paper/kq-generated/mine.txt", "mine");
      // The person edits the file: it is no longer unchanged, so it stays.
      writeFileSync(DEF(p), `${readFileSync(DEF(p), "utf8")}% edited\n`);
      p.put("paper/main.tex", "no macros, no input");
      await p.run();
      assert.ok(existsSync(DEF(p)), "a changed file is not removed");
      // A fresh build, unchanged file: removed, the folder stays while the person's file is in it.
      const q = project();
      try {
        q.put("paper/main.tex", `${INPUT}\\kqfigure{R-00000000}`);
        q.put("paper/kq-generated/mine.txt", "mine");
        await q.run();
        q.put("paper/main.tex", "plain");
        await q.run();
        assert.equal(existsSync(DEF(q)), false);
        assert.equal(readFileSync(join(q.folder, "kq-generated", "mine.txt"), "utf8"), "mine");
      } finally {
        q.done();
      }
    } finally {
      p.done();
    }
  });

  it("removes nothing that no previous build wrote, however it looks", async () => {
    const p = project();
    try {
      p.put("paper/main.tex", "plain");
      p.put(`paper/${DEFINITIONS_FILE}`, `${KQ_MARK}\n`);
      await p.run();
      assert.ok(existsSync(DEF(p)));
    } finally {
      p.done();
    }
  });

  it("an empty folder it made is removed with its last file", async () => {
    const p = project();
    try {
      p.put("paper/main.tex", `${INPUT}`);
      await p.run();
      p.put("paper/main.tex", "plain");
      await p.run();
      assert.equal(existsSync(join(p.folder, "kq-generated")), false);
    } finally {
      p.done();
    }
  });
});

describe("texEscape", () => {
  it("escapes TeX's special characters and folds line breaks", () => {
    assert.equal(
      texEscape("a_b & 50% $x$ #1 {y} ~ ^ \\"),
      "a\\_b \\& 50\\% \\$x\\$ \\#1 \\{y\\} \\textasciitilde{} \\textasciicircum{} \\textbackslash{}",
    );
    assert.equal(texEscape("two\nlines\t"), "two lines");
  });

  it("also defuses what TeX acts on in running text and at the start of a table row", () => {
    // `[` and `]` after a row's `\\` are read as its optional argument, `*` as the starred break.
    assert.equal(texEscape("[x]"), "{[}x{]}");
    assert.equal(texEscape("*y"), "{*}y");
    // Ligatures and the characters whose glyph depends on the font encoding.
    assert.equal(texEscape("1--2"), "1-{}-2");
    assert.equal(texEscape("a---b"), "a-{}-{}-b");
    assert.equal(texEscape("it''s"), "it'{}'s");
    assert.equal(texEscape("`a`"), "\\textasciigrave{}a\\textasciigrave{}");
    assert.equal(texEscape('say "hi"'), "say \\texttt{\\char34}hi\\texttt{\\char34}");
    assert.equal(texEscape("<a>|b"), "\\textless{}a\\textgreater{}\\textbar{}b");
    // A single hyphen and an accent are text.
    assert.equal(texEscape("a-b é"), "a-b é");
  });
});
