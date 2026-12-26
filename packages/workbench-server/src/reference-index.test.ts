import assert from "node:assert/strict";
import { test } from "node:test";
import { keepFile, listArtifacts, noteOrigin, writeNote } from "./notebook-notes.js";
import { listReferences, readReferences } from "./reference-index.js";
import { withHarness } from "./test-support.js";

const now = new Date("2026-12-26T10:00:00.000Z");
const cell = { cell_type: "code", source: "plot()", metadata: {}, outputs: [], execution_count: 4 };

test("a kept figure is a reference with no note, and the first note about it is that same reference", () =>
  withHarness(async (h) => {
    const { projectDir } = h.fixture;
    const before = listReferences(projectDir).length;
    const source = { notebook: "analysis/a.ipynb", cellIndex: 2, cellId: "c3", output: 0 };
    const kept = { extension: "png", mime: "image/png", kind: "figure", bytes: Buffer.from("x") };
    await keepFile(projectDir, {
      kept: { ...kept, kind: "figure" },
      source,
      now,
      name: "S-N curve",
    });
    await keepFile(projectDir, {
      kept: { extension: "txt", mime: "text/plain", kind: "text", bytes: Buffer.from("3") },
      source,
      now,
    });
    const [alone, ...others] = listReferences(projectDir).slice(before);
    assert.deepEqual(others, []);
    assert.ok(alone?.type === "figure");
    assert.equal(alone.title, "s-n-curve");
    assert.equal(alone.anchor.notebook, "analysis/a.ipynb");
    assert.equal(readReferences(projectDir)(alone.id)?.id, alone.id);
    const listed = await h.call("manuscript.references", { type: "figure" });
    assert.ok(listed.type === "figure");
    assert.equal(listed.figures.find(({ id }) => id === alone.id)?.insertable, true);

    const artifact = listArtifacts(projectDir).find(({ kind: one }) => one === "figure");
    assert.ok(artifact);
    const note = (title: string) =>
      writeNote(projectDir, {
        title,
        text: "",
        tags: [],
        anchor: { notebook: "analysis/a.ipynb", cell: cell as never, cellIndex: 2, artifact },
        now,
        origin: noteOrigin(projectDir),
      });
    await note("The fatigue curve");
    assert.equal(readReferences(projectDir)(alone.id)?.title, "The fatigue curve");
    assert.equal(listReferences(projectDir).length, before + 1);
    await note("Another thought about it");
    assert.equal(new Set(listReferences(projectDir).map(({ id }) => id)).size, before + 2);
  }));
