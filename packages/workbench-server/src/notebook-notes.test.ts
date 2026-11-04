import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import type { NbCell, NbOutput } from "./ipynb.js";
import {
  intact,
  keepArtifact,
  keepable,
  listArtifacts,
  noteMarkdown,
  slug,
  tableCsv,
  writeNote,
} from "./notebook-notes.js";

let dir: string;
before(() => {
  dir = mkdtempSync(join(tmpdir(), "nb-notes-"));
});
after(() => rmSync(dir, { recursive: true, force: true }));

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
  it("is a file in artifacts/ with its hash and where it came from, and never over another", async () => {
    const first = await keepArtifact(dir, { output: figure, name: "S–N curve", source, now });
    assert.equal(first.file, "s-n-curve.png");
    assert.match(first.hash, /^sha256:[0-9a-f]{64}$/);
    assert.equal(first.bytes, PNG.length);
    assert.deepEqual(readFileSync(join(dir, "artifacts", first.file)), PNG);
    const second = await keepArtifact(dir, { output: figure, name: "S–N curve", source, now });
    assert.equal(second.file, "s-n-curve-2.png");
    const [a, b] = listArtifacts(dir);
    assert.deepEqual([a?.name, b?.name], ["s-n-curve", "s-n-curve-2"]);
    assert.equal(a?.source.environment, "fatigue-fe");
    assert.equal(a?.createdAt, "2026-11-04T12:00:00.000Z");
  });

  it("says whether the file still has the bytes it was kept with", async () => {
    const kept = await keepArtifact(dir, { output: table, source: { ...source, output: 1 }, now });
    assert.equal(kept.file, "fatigue-sn-fit-cell-2-output-2.csv");
    assert.equal(intact(dir, kept), true);
    writeFileSync(join(dir, "artifacts", kept.file), "edited\n");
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

  it("names its notebook, cell and run, and holds the person's words and the cell's code", () => {
    const text = noteMarkdown({
      title: "Basquin fit, cell 2",
      text: "b = -0.088.",
      tags: ["fatigue", "s-n curve"],
      anchor: { notebook: "analysis/fatigue-sn-fit.ipynb", cell: code, cellIndex: 1 },
      now,
    });
    assert.match(
      text,
      /^---\ntitle: "Basquin fit, cell 2"\ntags: \[fatigue, s-n curve\]\nnotebook: analysis\/fatigue-sn-fit\.ipynb\ncell: fit\nrun: 2\n/,
    );
    assert.match(
      text,
      /# Basquin fit, cell 2\n\nb = -0\.088\.\n\n```python\nb = 1\nprint\(b\)\n```\n$/,
    );
  });

  it("embeds a kept figure where it is, and a table or text as a block", async () => {
    const kept = await keepArtifact(dir, { output: figure, name: "the figure", source, now });
    const withFigure = noteMarkdown({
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
    });
    assert.match(withFigure, /artifact: the-figure\.png\nartifact_hash: "sha256:/);
    assert.match(withFigure, /!\[T\]\(\.\.\/artifacts\/the-figure\.png\)/);
    assert.match(
      noteMarkdown({
        title: "T",
        text: "",
        tags: [],
        anchor: { notebook: "n.ipynb", cell: code, cellIndex: 1, output: table, outputIndex: 1 },
        now,
      }),
      /```csv\n,coupon,note\n/,
    );
    assert.match(
      noteMarkdown({
        title: "T",
        text: "",
        tags: [],
        anchor: { notebook: "n.ipynb", cell: code, cellIndex: 1, output: printed, outputIndex: 0 },
        now,
      }),
      /```text\nb = -0\.088\n```/,
    );
    assert.match(
      noteMarkdown({
        title: "T",
        text: "",
        tags: [],
        anchor: { notebook: "n.ipynb", cell: code, cellIndex: 1, output: figure, outputIndex: 0 },
        now,
      }),
      /keep it as an artifact to embed it here/,
    );
  });

  it("is a free note without an anchor, written as notes/<slug>.md and never over another", async () => {
    mkdirSync(join(dir, "notes"), { recursive: true });
    const one = await writeNote(dir, { title: "Free thought", text: "words", tags: [], now });
    const two = await writeNote(dir, { title: "Free thought", text: "more words", tags: [], now });
    assert.deepEqual([one, two], ["notes/free-thought.md", "notes/free-thought-2.md"]);
    assert.doesNotMatch(readFileSync(join(dir, one), "utf8"), /notebook:/);
  });

  it("quotes a title that YAML would misread", () => {
    assert.match(
      noteMarkdown({ title: "C: a #1 {fit}", text: "", tags: ["a: b"], now }),
      /title: "C: a #1 \{fit\}"\ntags: \["a: b"\]/,
    );
  });
});
