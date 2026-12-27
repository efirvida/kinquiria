import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, posix } from "node:path";
import { after, before, describe, it } from "node:test";
import { layoutPath, layoutRelative, parseNote } from "@kinquiria/core";
import { PROJECT_SCHEMA } from "@kinquiria/harness";
import type { NbCell, NbOutput } from "./ipynb.js";
import {
  intact,
  keepArtifact,
  keepable,
  listArtifacts,
  noteMarkdown,
  noteOrigin,
  slug,
  tableCsv,
  writeNote,
} from "./notebook-notes.js";

let dir: string;
before(() => {
  dir = mkdtempSync(join(tmpdir(), "nb-notes-"));
});
after(() => rmSync(dir, { recursive: true, force: true }));

/** A kept file as a note, which lives in the notes folder, links to it. */
const fromNotes = (name: string) =>
  posix.relative(layoutRelative("notes"), layoutRelative("keptOutputs", name));

const TABLE = `<table border="1" class="dataframe"><thead><tr style="text-align: right;"><th></th><th>coupon</th><th>note</th></tr></thead><tbody><tr><th>0</th><td>C01</td><td>a, "b"</td></tr><tr><th>1</th><td>C&amp;2</td><td>x</td></tr></tbody></table>`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const figure: NbOutput = {
  output_type: "display_data",
  metadata: {},
  data: { "image/png": PNG.toString("base64"), "text/plain": ["<Figure>"] },
};
const table: NbOutput = {
  output_type: "execute_result",
  execution_count: 1,
  metadata: {},
  data: { "text/html": [TABLE], "text/plain": "coupon" },
};
const printed: NbOutput = { output_type: "stream", name: "stdout", text: ["b = -0.088\n"] };
const source: import("./notebook-notes.js").Provenance = {
  notebook: "analysis/fatigue-sn-fit.ipynb",
  cellIndex: 1,
  cellId: "fit",
  output: 0,
  executionCount: 2,
  environment: "fatigue-fe",
  lockDigest: "e7f3a91c",
};
const now = new Date("2026-11-04T12:00:00Z");
const ORIGIN = { actor: { id: "human:ana" }, project: "blade-fatigue-0a1b2c3d" };

describe("names made from words", () => {
  it("are lower-case ASCII with single dashes, and never empty", () => {
    assert.equal(slug("Basquin fit, cell 2", "x"), "basquin-fit-cell-2");
    assert.equal(slug("Ajuste de S–N · ¿señal?", "x"), "ajuste-de-s-n-senal");
    assert.equal(slug("../../etc/passwd", "x"), "etc-passwd");
    assert.equal(slug("???", "fallback"), "fallback");
    assert.ok(slug("a".repeat(200), "x").length <= 60);
  });
});

describe("a table output as CSV", () => {
  it("keeps the text of the cells, decodes entities and quotes what needs it", () => {
    assert.equal(tableCsv(TABLE), `,coupon,note\n0,C01,"a, ""b"""\n1,C&2,x\n`);
    assert.equal(tableCsv("<p>no table</p>"), undefined);
  });
});

describe("what an output can be kept as", () => {
  it("is a PNG file for an image, a CSV for a table and text for the rest, and nothing for an error", () => {
    assert.deepEqual([keepable(figure)?.extension, keepable(figure)?.kind], ["png", "figure"]);
    assert.deepEqual(keepable(figure)?.bytes, PNG);
    assert.deepEqual([keepable(table)?.extension, keepable(table)?.kind], ["csv", "table"]);
    assert.deepEqual([keepable(printed)?.extension, keepable(printed)?.kind], ["txt", "text"]);
    assert.equal(
      keepable({ output_type: "error", ename: "E", evalue: "v", traceback: [] }),
      undefined,
    );
    const svg: NbOutput = {
      output_type: "display_data",
      metadata: {},
      data: { "image/svg+xml": ["<svg/>"] },
    };
    assert.equal(keepable(svg)?.extension, "svg");
  });
});

describe("a kept artifact", () => {
  it("is a file in .kinquiria/kept-outputs/files/ with its hash and where it came from, and never over another", async () => {
    const first = await keepArtifact(dir, { output: figure, name: "S–N curve", source, now });
    assert.equal(first.file, "s-n-curve.png");
    assert.match(first.hash, /^sha256:[0-9a-f]{64}$/);
    assert.equal(first.bytes, PNG.length);
    assert.deepEqual(readFileSync(layoutPath(dir, "keptOutputs", first.file)), PNG);
    const second = await keepArtifact(dir, { output: figure, name: "S–N curve", source, now });
    assert.equal(second.file, "s-n-curve-2.png");
    const [a, b] = listArtifacts(dir);
    assert.deepEqual([a?.name, b?.name], ["s-n-curve", "s-n-curve-2"]);
    assert.equal(a && "environment" in a.source && a.source.environment, "fatigue-fe");
    assert.equal(a?.createdAt, "2026-11-04T12:00:00.000Z");
  });

  it("says whether the file still has the bytes it was kept with", async () => {
    const kept = await keepArtifact(dir, { output: table, source: { ...source, output: 1 }, now });
    assert.equal(kept.file, "fatigue-sn-fit-cell-2-output-2.csv");
    assert.equal(intact(dir, kept), true);
    writeFileSync(layoutPath(dir, "keptOutputs", kept.file), "edited\n");
    assert.equal(intact(dir, kept), false);
  });

  it("refuses an output that has nothing to keep", async () => {
    await assert.rejects(
      () =>
        keepArtifact(dir, {
          output: { output_type: "error", ename: "E", evalue: "v", traceback: [] },
          source,
          now,
        }),
      /nothing to keep/,
    );
  });
});

describe("a note", () => {
  const code: NbCell = {
    cell_type: "code",
    id: "fit",
    execution_count: 2,
    metadata: {},
    outputs: [],
    source: ["b = 1\n", "print(b)"],
  };

  const read = (text: string) => {
    const parsed = parseNote(text);
    assert.ok("note" in parsed, JSON.stringify(parsed));
    return parsed.note;
  };

  it("is a cell note of core's model: names its notebook, cell and run, and holds the person's words and the cell's code", () => {
    const text = noteMarkdown({
      id: "R-0a1b2c3d",
      origin: { actor: { id: "human:ada" }, project: "fatigue-thesis" },
      title: "Basquin fit, cell 2",
      text: "b = -0.088.",
      tags: ["fatigue", "s-n curve"],
      anchor: { notebook: "analysis/fatigue-sn-fit.ipynb", cell: code, cellIndex: 1 },
      now,
    });
    const { reference, body } = read(text);
    assert.equal(reference.id, "R-0a1b2c3d");
    assert.equal(reference.type, "cell");
    assert.equal(reference.title, "Basquin fit, cell 2");
    assert.deepEqual(reference.tags, ["fatigue", "s-n curve"]);
    assert.deepEqual(reference.origin, {
      by: "person",
      actor: { id: "human:ada" },
      project: "fatigue-thesis",
      from: "notebook",
    });
    assert.deepEqual(reference.anchor, {
      notebook: "analysis/fatigue-sn-fit.ipynb",
      cell: "fit",
      run: 2,
    });
    assert.match(
      body,
      /^# Basquin fit, cell 2\n\nb = -0\.088\.\n\n```python\nb = 1\nprint\(b\)\n```$/,
    );
    assert.match(text, /\ntitle: "Basquin fit, cell 2"\ntags: \["fatigue","s-n curve"\]\n/);
  });

  it("addresses a cell with no id by its 1-based position", () => {
    const { id: _id, ...noId } = code;
    const { reference } = read(
      noteMarkdown({
        title: "T",
        text: "",
        tags: [],
        anchor: { notebook: "n.ipynb", cell: noId, cellIndex: 4 },
        now,
        origin: ORIGIN,
      }),
    );
    assert.deepEqual(reference.anchor, { notebook: "n.ipynb", cell: "index:5", run: 2 });
  });

  it("embeds a kept figure where it is (a figure note), a kept table is a table note, and a table or text as a block", async () => {
    const kept = await keepArtifact(dir, { output: figure, name: "the figure", source, now });
    const withFigure = read(
      noteMarkdown({
        title: "T",
        text: "",
        tags: [],
        anchor: {
          notebook: "n.ipynb",
          cell: code,
          cellIndex: 1,
          output: figure,
          outputIndex: 0,
          artifact: kept,
        },
        now,
        origin: ORIGIN,
      }),
    );
    assert.equal(withFigure.reference.type, "figure");
    assert.deepEqual(withFigure.reference.anchor, {
      artifact: ".kinquiria/kept-outputs/files/the-figure.png",
      hash: kept.hash,
      notebook: "n.ipynb",
      cell: "fit",
      run: 2,
      output: 0,
    });
    assert.ok(withFigure.body.includes(`![T](${fromNotes("the-figure.png")})`), withFigure.body);
    const keptTable = await keepArtifact(dir, { output: table, name: "the table", source, now });
    const tableNote = read(
      noteMarkdown({
        title: "T",
        text: "",
        tags: [],
        anchor: {
          notebook: "n.ipynb",
          cell: code,
          cellIndex: 1,
          output: table,
          outputIndex: 1,
          artifact: keptTable,
        },
        now,
        origin: ORIGIN,
      }),
    );
    assert.equal(tableNote.reference.type, "table");
    assert.match(tableNote.body, /```csv\n,coupon,note\n/);
    const unkept = read(
      noteMarkdown({
        title: "T",
        text: "",
        tags: [],
        anchor: { notebook: "n.ipynb", cell: code, cellIndex: 1, output: table, outputIndex: 1 },
        now,
        origin: ORIGIN,
      }),
    );
    assert.equal(unkept.reference.type, "cell");
    assert.match(unkept.body, /```csv\n,coupon,note\n/);
    assert.match(
      read(
        noteMarkdown({
          title: "T",
          text: "",
          tags: [],
          anchor: {
            notebook: "n.ipynb",
            cell: code,
            cellIndex: 1,
            output: printed,
            outputIndex: 0,
          },
          now,
          origin: ORIGIN,
        }),
      ).body,
      /```text\nb = -0\.088\n```/,
    );
    assert.match(
      read(
        noteMarkdown({
          title: "T",
          text: "",
          tags: [],
          anchor: { notebook: "n.ipynb", cell: code, cellIndex: 1, output: figure, outputIndex: 0 },
          now,
          origin: ORIGIN,
        }),
      ).body,
      /keep it as an artifact to embed it here/,
    );
  });

  it("is a free note without an anchor, written as <notes folder>/<slug>.md and never over another", async () => {
    mkdirSync(layoutPath(dir, "notes"), { recursive: true });
    const one = await writeNote(dir, {
      title: "Free thought",
      text: "words",
      tags: [],
      now,
      origin: ORIGIN,
    });
    const two = await writeNote(dir, {
      title: "Free thought",
      text: "more words",
      tags: [],
      now,
      origin: ORIGIN,
    });
    assert.deepEqual(
      [one, two],
      [layoutRelative("notes", "free-thought.md"), layoutRelative("notes", "free-thought-2.md")],
    );
    const { reference, body } = read(readFileSync(join(dir, one), "utf8"));
    assert.equal(reference.type, "note");
    assert.deepEqual(reference.anchor, {});
    assert.match(reference.id, /^R-[0-9a-f]{8}$/);
    assert.match(body, /^# Free thought\n\nwords$/);
    assert.notEqual(read(readFileSync(join(dir, two), "utf8")).reference.id, reference.id);
  });

  it("keeps a title that YAML would misread, as a JSON string", () => {
    const text = noteMarkdown({
      title: "C: a #1 {fit}",
      text: "",
      tags: ["a: b"],
      now,
      origin: ORIGIN,
    });
    assert.match(text, /\ntitle: "C: a #1 \{fit\}"\ntags: \["a: b"\]/);
    assert.equal(read(text).reference.title, "C: a #1 {fit}");
  });
});

describe("who answers for a note", () => {
  it("is the person and the project.id of project.yaml, or the folder's name when there is none", () => {
    const folder = mkdtempSync(join(tmpdir(), "nb-origin-"));
    try {
      assert.equal(noteOrigin(folder).project, basename(folder));
      assert.match(noteOrigin(folder).actor.id, /^human:./);
      assert.deepEqual(noteOrigin(folder, "human:ada").actor, { id: "human:ada" });
      mkdirSync(layoutPath(folder, "applicationFolder"));
      writeFileSync(
        layoutPath(folder, "projectFile"),
        `schema: ${PROJECT_SCHEMA}\nproject:\n  id: fatigue-thesis\n  title: Fatigue\n`,
      );
      assert.equal(noteOrigin(folder).project, "fatigue-thesis");
      // A descriptor that cannot be read does not stop a note from being made.
      writeFileSync(layoutPath(folder, "projectFile"), "project: [broken");
      assert.equal(noteOrigin(folder).project, basename(folder));
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
